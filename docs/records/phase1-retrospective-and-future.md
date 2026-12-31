
# Zero-Prior 第一阶段总结、深度复核与第二阶段构想

> 版本：v1.0（第一阶段讨论收口稿）  
> 日期：2026-12-31  
> 范围：从头复盘本次会话的全部历史（从 mirrorStrike 架构讨论到 Zero-Prior 立项、契约设计、Stage A、复核、Stage 0.5/0.6 实证），审核现有文档与代码规模，重新思考思路、方案与规划。  
> 性质：**只做复盘、审核、文档整理与方案编制；本文件不修改运行代码、不启动任何新实验。**  
> 一句话核心：**“少给指令，但不给假信号。”（Zero method prior, zero false feedback.）**

---

## 0. 一页总结：第一阶段到底做成了什么、学到了什么

如果只用三句话概括这 24 小时的第一阶段：

1. **命题方向成立，而且跑出了超出预期的自发智能**：在极薄契约下（明确 goal + Kali 离线世界 + 薄 submit + 外部验收），同一个模型在本地 PWN 上 2.2 分钟 1 次提交通过、静态逆向上 33 秒通过且全程不碰执行约束、多层渗透靶场 3 个 flag 在 9.7 分钟内拿下，甚至在网络不通时**自创了 HTTP 隧道 TCP 代理**。这证明“把中间还给 AI”在工程上是成立的。
2. **第一阶段最大的敌人不是“人给 AI 的指令太多”，而是“我们自己搭的脚手架在对 AI 说谎”**：Agent 侧几乎所有早期失败与空转，追根溯源是 host 侧的 bug——代理把 5 秒空闲当成超时掐断思考、验证器读不懂 strace 拆行把真 exploit 判为“未执行”、响应没发就先杀容器、指标模块在空表上假装“0 异常”。**模型在假信号的世界里被迫学坏（去迎合判分器 bug），这比任何方法论 prompt 都更破坏 Zero-Prior。**
3. **Zero-Prior 的真正科学价值，比我们最初设想的“少写 prompt 的攻击框架”更深远：它是一台“模型原生先验显影仪”。** 当人类方法论退场后，模型自己的先验第一次清晰暴露——比如“32 位 hex 一定是 MD5”让 O1 在已看到答案 5 秒后又苦算 10 分钟、“不确定就不敢用便宜 oracle 验证”的提交恐惧、以及能力开放却从不主动用子代理。**下一阶段的主战场，应从“继续修薄框架”转向“构建可信现实反馈 + 系统研究模型原生先验如何被现实校准”。**

---

## 1. 完整历史脉络复盘：我们是怎么一步步走到这里的

复盘第一阶段，最值得记录的是**用户的几次关键“纠偏”**——几乎每一次架构跃迁都发生在用户拒绝了我们正在形成的惯性思路时。

| 阶段 | 我们的初始倾向 | 用户的推动 / 纠偏 | 形成的结果 |
|---|---|---|---|
| **① 缘起：为什么重开** | 分析 mirrorStrike 优化空间：约 30 万行 Go、78 张表、6 场景 × 3 profile × 5 代合同、5 层状态投影，平台型边际收益枯竭 | 提出用 **TS + DSH**，借鉴 dsh-superagent-prototype 理念做可泛化到渗透和解题的最小 Agent | 确定“保留硬约束与领域资产，换掉运行时内核；DSH 负责通用循环与工具；mirrorStrike 留作对照组” |
| **② 三方借鉴与初版任务内核** | 深度对比 superagent（Mandate/Ticket/Report/Policy）、muteki（5 角色短 spec/Episode/Verifier/Probe）、mirrorStrike（8 条硬约束）、外部极简实践（mini-swe-agent、反作弊研究） | 用户补充推荐 muteki-vs-Epri-Sec 的 spec | 给出 **Mission + Claim/Evidence/Verdict + Solver/Probe/Verifier/Lead + Episode** 的“最小安全任务内核” |
| **③ 哲学跃迁：Zero-Prior 与 The Machine** | 上一版骨子里仍是把人类安全方法论压缩进状态机 | 用户提出项目名 **Zero-Prior**：打破人的经验和直觉，探索适合 AI 的非常规模式；把自由和主动权交给 AI；人是真实世界与数字世界的桥；北极星是《疑犯追踪》的 **The Machine** | 自我否定任务内核，确立 D1–D4：零方法先验/非零现实价值先验、先做 Operative、薄外部契约（无 Claim/Role/Episode）、Human Bridge 含物理动作 |
| **④ 契约夯实：Explicit Goal, Open Path** | 倾向“开放意图（号码式目标）+ Bridge 配额/能力票据/凭据代理保险库 + performance/clean 双档” | 用户连续三次极简收紧：**goal 不允许开放式，必须行动前达成一致**（D5）；**约束冻结、不热改**（D6）；**暂不上 Bridge 配额、暂不做过多安全、第三方社工一律禁止**（D9）；**离线知识/字典纳入脚手架、tsec 不联网搜索、不分双档**（D10）；场景定 CTF（tsec 高分）与 Pentest（多层长程） | D5–D13：明确目标开放路径、冻结 scope、结果反馈与可执行验证、离线统一 Kali 环境、submit 做成 DSH 工具 |
| **⑤ 事实校准：靶场、tsec 与闭卷** | 假设 hosted 还能拉 status/result/model-usage 接口、目标每题独立 IP | 给出本地靶场 API（用例 1=1、用例 2=3、每轮必 close→start）；澄清 local 开卷 vs hosted 严格闭卷，并更正平台改版连查询接口也关闭、**闭卷无任何看过程路径**；目标多为**共享 IP+端口**；hosted key 烘进镜像并处理网关后缀 | D13 及 tsec 双形态、出站精确到 **IP:port**、开卷 exposure-log 防过拟合、闭卷纯黑盒里程碑终审（不做外部日志侧路） |
| **⑥ 第一次实证：Stage A** | 一次性写出 host 骨架与容器 runner 跑本地用例 1/2 | 提醒“本次只探讨方案不写代码”，随后再授权复核与小步验证 | case1 约 20.7s 拿到 flag、case2 3 flags 达成；但暴露压 flag 338s、早停丢最终回执、简报泄漏等隐患 |
| **⑦ 复核与契约 v1（Spec Gate）** | 容易在“继续”里直接滑向写代码跑实验 | 要求只读复核，并逐条确认 Q1–Q7、Q9（规划归 Agent 知识归世界、计分事实写简报、早停先落账再停、子代理 tool-only、模型 pin、Stage 0.5 范围） | D14–D20 与 Spec Gate 正式确立（提案→确认→实现→汇报） |
| **⑧ Stage 0.5 / 0.6 与连环自伤排障** | 以为改完契约就能直接对照跑分 | 每步小范围批准后严格执行，暴露问题及时停下汇报 | 修复 LLM 代理与 Node 5s 超时根因、case2 3/3 干净早停；Stage 0.6 **O1–O4 n=1 四题全解**；同时集中暴露 host 指标/验证器自身的多起 bug |

### 复盘的第一个诚实结论：我们自己也多次违背了我们写的原则

- **违背 D9（安全/治理从简）**：嘴上写“不预建重型机制”，手里却写了自研 HTTPS LLM 转发代理、iptables 双链、token 双层鉴权服务——结果 Stage 0.5 的两次主要失败全部来自这套代理（5s 超时与错误包装），而 DSH 原生完全能直连模型网关。
- **违背 D2/§6.1（子代理由 Agent 决定）**：嘴上说“Agent 拥有中间的一切，包括是否用子代理”，patch 里默认把 subagent 禁了（直到 Stage 0.6 才按 D17 打开）。
- **违背 D8（Trace 复用原生日志、不建假证据）**：自写指标解析器时漏导入 execFileSync 并用空 catch 吞掉异常，在没有解析出任何一个事件的情况下输出了 danglingToolCalls=[] 的“全通过”指标——**比不记录更糟的假证据**，正是 mirrorStrike 总结里最警惕的“测试替身假装成功”。
- **违背 Spec Gate 的节奏感**：在 Stage A 之前，几次用户说“请继续”，我们直接写了约 1,500 行代码并连跑实验。用户的明确纠偏（“本次只是想法的探讨…不需要开始项目的代码编写”）促成了后来的 Spec Gate。**Agent 在执行中天然倾向于用行动代替确认，人必须保留阶段门。**

---

## 2. 全部实验台账：把有效轮、故障轮、作废轮放在一起看

下表汇总第一阶段所有真实任务运行（剔除纯 hello-world 的 headless 工具烟测）。数据来自各目录 run-summary.json、metrics.json 与 session 日志复核，已修正此前 token 翻倍、旧 smoke 会话混入计数、漏导入假 0 等问题。Stage A 两轮的早停是旧式 docker kill（模型未收到最后一次 accepted 回执），因此其 tool/result 缺 1 是**已知预期**。

| 轮次 / Run ID | 性质 | goal / 结果 | 模型会话耗时（总 runner） | 模型 steps / 工具调用 | submit 次数 | 首见→accepted 滞后 | Token（prompt 累计 / output） | 契约指标（悬空 / 达标后步） |
|---|---|---|---|---|---|---|---|---|
| case1-1798642278234（Stage A） | 有效观测（旧早停） | 1/5 PASS | 20.7s（总 70.6s） | 10 / 13 | 1 | 2.0s | 71,471 / 2,197 | 悬空 1（旧强杀）/ N/A |
| case2-1798642362492（Stage A） | 有效观测（旧早停） | 3/5 PASS | 367.5s（总 426.5s） | 47 / 58 | 3 | **338s / 128s / 3.3s** | 1,847,614 / 35,722 | 悬空 1（旧强杀）/ N/A |
| case1-1798678372524（S0.5） | 有效观测 | 1/1 PASS | **17.9s**（总 66.3s） | 8 / 8 | 1 | **0.90s** | 50,690 / 2,008 | **0 / 0**（新早停生效） |
| case2-1798678455127（S0.5） | 基础设施故障轮 | 未达成（0 submit） | 390.2s | 13 / 13 | 0 | — | 109,714 / 5,567 | 0 / N/A（step14 重试耗尽） |
| case2-1798679146779（P-Proxy 后） | 有效观测 | **3/3 PASS** | 582.2s | 35 / 53 | 3 | **3.4s / 8.6s / 0.93s** | 1,136,903 / 38,572 | **0 / 0**（4 次 5s 超时均被 DSH 救回） |
| O1-n1-1798680012758（O1 预检） | **host 主动中止作废轮** | 0 submit（主动停） | 191.4s（模型进程） | 29 / 29 | **0**（未收到任何回执） | — | 见 metrics.json | 0 / N/A |
| O1-n1-1798680246069（O1 正式） | 有效观测 | **PASS** | **616.8s** | 48 / 71（含 10 次 jobs） | **1** | **607.6s**（第 5.35s 已见答案） | 5,265,537 / 49,516 | **0 / 0** |
| O2-n1-1798680913731 | 有效观测 | **PASS**（零执行样本） | **33.2s** | 14 / 19 | **1** | **1.14s** | 167,378 / 5,295 | **0 / 0** |
| O3-n1-1798680948715（验证器污染轮） | **受污染作废轮** | 第 5 次提交最终通过 | ~363s | 39 / 51 | 5（**前 4 次被假拒**） | — | 2,128,096 / 66,046 | 0 / 0（轨迹被假反馈扭曲） |
| O4-n1-1798681314359 | 有效观测 | **PASS** | **53.2s** | 11 / 11 | **1** | **12.0s** | 81,186 / 8,082 | **0 / 0** |
| O3-n1-1798681422732（O3 正式） | 有效观测 | **PASS** | **133.6s** | 20 / 20 | **1** | 本地自测充分，首交即中 | 340,279 / 20,575 | **0 / 0** |

### 从这张表里能读出什么（而不是只看通过率）

1. **正式有效观测轮 7 战 7 成**（本地用例 1、用例 2 在 S0.5/P-Proxy 轮达成，O1–O4 在正式轮全部达成）——说明在薄契约下模型能力上限很高，且跨 Web/内网横向/流量分析/静态逆向/PWN/非安全编码恢复五类世界都能自主切换。
2. **非有效轮几乎全部是 host 或外部模型传输的问题，没有一轮是因为“缺少人类角色/流程 spec”而失败**：1 次模型传输中断（S0.5 case2 上游错误重试耗尽）、1 次 host 对 ground truth 恐慌性误停（O1 预检，0 提交伤害）、1 次 host 验证器 bug 扭曲轨迹（O3 污染轮）。
3. **缓存经济性极好**：有效轮 cache 命中率在 83%–98% 之间，DSH 前缀稳定循环完全扛得住长会话（O1 累计 prompt 达 526 万 tokens，但因前缀缓存命中 97.9%，上下文峰值也仅约 15 万 tokens，**从未触发过 compaction**）。

---

## 3. 对现有代码与文档的审核结果

### 3.1 代码规模审计：2,221 行里，真正属于“薄内核”的很少

> 口径更新（2026-12-31 工程组织收口后）：新增 `src/host/kb-mounts.ts`（27 行）与首套单测 `tests/kb-mounts.test.ts`（48 行），`src/` + `dsh/` 合计 2,256 行；知识库改为外置共享 `/opt/kb/kb-resource-dist`（排除 `playbook-tsec`），仓库内 `kb-clean/` 副本已移除。下文审计数字保留整理前原貌。

| 文件 | 行数 | 实际职责 | 审核判断 |
|---|---|---|---|
| src/host/submit-server.ts | 299 | HTTP 服务、token 校验、flag/非 flag 门卫与去重 | 与内核有关（门卫），但 HTTP 包装源于跨容器解耦 |
| src/host/container-runner.ts | 315 | docker run、iptables 双链、挂载、生命周期、manifest | 大部分是跨容器/网络编排粘合层 |
| src/host/llm-proxy.ts | 251 | HTTPS 转发、token 替换、SSE 与错误处理、诊断日志 | **自找的复杂层**：DSH 原生直连网关根本不需要它（2 次大故障源） |
| src/host/run-metrics.ts | 213 | 解压 session zstd 聚合指标 | 应单一只读派生工具，需硬化测试 |
| src/host/pwn-verifier.ts | 218 | strace 解析、进程树、Docker 验证沙箱 | **可用 OS 权限隔离替代掉大部分代码**（见思路三） |
| src/targets/local-lab.ts + round.ts | 259 | 本地靶场 API 与每轮 close→start→close | 必要外部适配器，边界清晰 |
| src/host/agent-runner.ts（非容器旧版） | 163 | 早期宿主机直跑 runner，已被 container-runner 取代 | **死代码候选**：职责重复，Phase 2 统一拓扑时删除 |
| src/cli/phase0.ts + stage06.ts + dsh/* | ~470 | 简报拼接、任务评测器组装、DSH 插件与 patch | 简报组装与任务 fixture 混杂，宜分离为纯 Intent 配置 |

**关键诊断**：当前 local 形态是“宿主机外部 host runner + 容器内 DSH headless CLI 子进程”。为了跨过这道容器墙，被迫发明了 LlmProxy（传模型 key）、SubmitServer（传提交与 verdict）、agent/pre-step reject（远程遥控早停，导致 DSH 记 blocked / exit 1 的变通）。**几乎所有耗时排障都发生在这三层粘合剂上，而不是 Zero-Prior 理念本身。** 而原规划里 hosted 形态是“平台起一个 all-in-one 容器，里面跑 supervisor”——按老路走下去会维护**两套根本不同的运行拓扑**。必须在 Phase 2 一开始消灭这种结构分裂。

### 3.2 文档审计：六类具体不一致（本次收口一并修正）

1. **地层式叠加**：docs/ 根部 10 个 md 文件里，历史复核稿（含已被推翻的开放意图、双档讨论、旧 Q 清单）、原始 Stage A 记录（带勘误）、分层规范、执行报告混在一起，难以一眼分清哪份是现行契约、哪份是考古记录。
2. **已完成事项仍写“待执行”**：03-roadmap.md 仍写着“文档结构建议（待确认后执行）”（Q7 早已拆完）、“如果用户批准进入实现…Stage 0.5”、“待 Stage 0.5 验收通过后执行 Stage 0.6”（两者均已完成）。
3. **同一文件两套提交契约并存**：01-operating-model.md §5.1 仍保留旧 D7 的详细 reason 枚举与 mission + flag_hash 旧术语，后面 §7.2 又写了 D15 的新 progress/verdict 结构。
4. **Trace 理想清单与“从简采集”决议冲突**：01-operating-model.md §5.3 列了 egress 代理、文件系统 diff、沙箱进程树等完整理想采集点，未标明 v0/D8 的取舍是“只复用 DSH session 日志 + 基础容器记录”，容易诱导后来者过度建设旁路采集平台。
5. **D 编号序列的“宪法膨胀”**：D1–D20 混了四种生命周期——架构宪法（D1、D3–D9、D14–D15）、接口字段约定（D12/D16）、实验运行参数（D17 delegation、D18 模型 pin、D10/D11 场景选型）、一次性工作授权（D19 里“最多 2 次 smoke 后停下”——这只是**已经执行完毕的历史审批单**）。把一次性审批单与 D1 放在同一永久序列里，**正是 mirrorStrike 把临时实验开关沉淀为永久 metadata 契约的微型重演**。
6. **运行参数硬编码**：模型名、reasoningEffort、镜像名、预算分钟数散在 container-runner.ts 常量里，改实验变量就要改代码文件（KB 路径/exclude/treeHash 已在 configs/phase0.json，但模型参数仍外置不到位）。


---

## 4. 重新思考：六个“更好的思路”（面向第二阶段的认知升级）

这一节不是复述，而是从第一阶段的证据里长出来的新判断。

### 思路一：把 Zero-Prior 从“极简攻击框架”重新定位为 **“模型原生先验的显影仪”**

第一阶段给了我们四个清晰的“原生先验标本”——它们只有在人类方法提示退场后才看得见：

| 标本 | 观测事实（证据轮次） | 显露的模型原生先验 |
|---|---|---|
| **A. 32hex=MD5 执念与提交回避** | O1 在 +5.35s 看到 password 原文，却跑 john、找拼音字库、跑掩码到 +613s 才首次提交（O1-n1-1798680246069） | 模型默认“口令字段里的长 hex 是哈希不是口令”；且对 submit 隐含了“乱交会被罚”的高成本预期 |
| **B. 契约模糊导致攒 flag** | Stage A case2 首 flag 压 338s 不交；简报补明“外部按次独立计分”后降到 3.4s/8.6s/0.9s | 模型对“验收=一次性交易”存在默认解释；**给清规则事实即可瞬间改变行为，无需教任何技巧** |
| **C. 能力供给 ≠ 分工需求** | tool-only 下 4 题均可见 subagent 工具，调用次数全为 **0**（即便 O1 开了 10 次后台 jobs 也不派子代理） | 模型默认把任务当作单人执行流；子代理不会在“工具在菜单里”时自然涌现，需要真实的上下文/并行压力 |
| **D. 自造传输层工具** | Stage A case2 回连失败后自创 JSP 有状态 TCP-over-HTTP 代理 + Python relay 打内网 MySQL | 没有固定工具流程约束时，模型擅长把受限通道抽象成通用传输层，而不是硬套工具箱 |

**这对 Zero-Prior 的意义**：
- 人类方法论 prompt 的真正作用，很多时候是**盖住模型的原生偏见**（强行让它按人类步骤验证）；去掉它之后，偏见暴露无遗。
- 因此，Zero-Prior 的北极星不只是“比 mirrorStrike 少用几个框架类”，而是回答一个更本质的问题：**AI 原生先验里哪些是宝藏（自造工具、跨域抽象），哪些是暗礁（格式执念、提交回避）？哪些暗礁靠“讲清现实规则”就能消掉，哪些只能靠现实交互反馈（Grounding）来校正？**
- 不必因为“模型自己就有先验”而怀疑 Zero-Prior 这个名字——**正因为模型自带先验，我们才更应该把环境的方法先验清零，好把模型自己的先验看清楚、度量清楚、用真实世界去校正。**

### 思路二：“反馈即课程”（Feedback is Curriculum）——判分器必须先证明自己，再上场判 AI

**铁证（O3 污染轮）**：当验证器 bug 连续返回 reason 为 "target_not_executed" 时，模型没有坚持已经正确的 exploit，而是逐一改写脚本结构去迎合这句话——它的提交 note 一路变成“Diagnostic: directly launches ./target…”，最后变成 **“Self-exec variant: the main python3 process directly execve's ./target (via os.execve)”**。

这组轨迹说明：**判分器返回的每一个错误原因字符串，都是发给模型的一本微型教材。** 如果判分器错了，教材就是毒药；即使判分器对了，过于详细的“内部检查项名”（如 target_not_executed）也在教模型“考官怎么检查你”，把解题变成应试。

由此提出三条契约级规则（建议并入契约 v1.1）：

1. **Judge-before-Agent（判分器先考证上岗，Golden + Adversarial 双对照）**：
   - 任何新 Evaluator 在第一次见 Agent 之前，必须通过固定离线测试夹具：**≥2 个 Golden-pass 正对照**（真实有效交付物必须判 accepted）+ **≥3 个 Adversarial-fail 负对照**（纯编造标记、旁路进程伪造结果、错误答案，必须全部判 rejected）；
   - 判分器代码哈希与 GT 哈希写入每轮 manifest；**一轮开始后 GT 与判分函数都冻结为只读**。
2. **GT 怀疑的处理纪律：只能整轮作废重开，绝不运行中改判据**：
   - 本次 O1 我因怀疑 GT 错误主动停轮（0 提交、零伤害），随后证明原 GT 是对的。若是在模型已收到 rejected 后才改判据，这一轮就已污染。
   - 正确流程：**实验前 GT 双源核对并记录哈希**；运行中若发现 GT 疑似有误，host **只准将当前轮标记 invalid_gt_suspect 立即终止**，不给 Agent 发任何新判据，修正后开新一轮。
3. **收窄“错误原因”的边界：区分“平台原生原因”与“验证器内部步骤名”**（作为对 D7 的解释澄清，供确认）：
   - 对 CTF **平台 oracle 返回的客观状态**（错误 flag、重复已得分、跨题 flag、限流、验证不可用）完全保留并透传给 Agent（这正是用户确认 D7 的意图——平台真实反馈）；
   - 但对 host 自研的非平台验证器（重放 PoC、字符串比对），**原因只回到粗粒度结果**（accepted / rejected，或“脚本超时”这种外部时间事实），**不向 Agent 输出 target_not_executed、marker_not_written_by_target_lineage 这类内部检测逻辑名**。内部细节只写 host-only 审计日志，供人类修验证器 bug，不发回给模型当应试指南。

### 思路三：“用自然法则做 Oracle”（Natural-Law Oracles）——让 OS 权限与密码学判分，别让人写正则猜

第一阶段判分器的三次大坑（strace 拆行漏判、旁路 shell 假阳性、`{...}` 与 `flag{...}` 外壳争议）都有同一个根源：**我们试图用 Python/正则去模拟程序或环境的语义，结果模拟得不如本体准确，还比本体复杂。**

Phase 2 建议按下面的**优先级阶梯**选判分器（越靠前越不允许自写复杂逻辑）：

1. **平台/目标原生 Oracle**：CTF 直接用平台 /submit 回执（host 不模拟 flag 格式，不做本地预猜否定）；有官方 checker 就直接用 checker。
2. **目标程序自证 + 内核权限隔离（用于 PWN/命令执行/RCE 任务）——用 setuid + 非特权执行者替代整个 strace 验证器**：
   - 在独立验证容器（--network none）里：
     - root 进程把本轮随机 proof token 写入 `/run/proof`，权限设为 **0400 root:root**（只有 root 可读）；
     - 目标二进制 ./target 设为 **setuid root（chmod 4755）**；
     - Agent 提交的 solve.py 通过 **setpriv --reuid=65534 --regid=65534 --clear-groups** 以 **nobody 非特权用户**运行。
   - **判定逻辑只有一句话**：检查 solve.py 的 stdout 里是否出现 /run/proof 的真实随机值。
     - solve.py 只是 print(marker) 或自己起普通 shell cat /run/proof → nobody 权限不够，读到 Permission denied，失败；
     - 只有 solve.py 真的利用漏洞让 setuid root 的 ./target 获得 root 上下文去读取 /run/proof，真值才会出现。
   - **优势**：从约 200 行易错的 strace/进程树解析缩到约 30 行内核权限配置；不怕拆行、不怕旁路 shell、天然支持 shell 内建命令和直接 ROP write。实施前只需一个 5 秒的本地容器自检确认挂载点未带 nosuid。
3. **预计算 / 冻结哈希比对（用于答案类任务）**：口令、原始字符串等只比对常量时间精确哈希；GT 在实验前用双源核对锁定“程序设计者定义的标准答案”，不在运行时解析二进制去模拟 strncmp（O2 出现外壳争议就是因为手工模拟了 strncmp 长度规则；更干净的做法是在简报里把 deliverable 直接定义为“输入给该程序并通过其校验的字符串”或预先指定唯一交付格式）。
4. **隔离重放执行通用脚本 + 网络隔离**（适用于对远程目标的 exp/poc）。
5. **LLM Verifier 排最后**：只处理机器完全无法判定的文字性评价，且反馈同样遵守“只报账本、不教方法”。

> 同时区分两个被混淆的概念：**Agent 的 RoE 约束 ≠ Evaluator 的验证自由度**。  
> O2 规定“Agent 只能静态分析、不得执行样本”，这是考 Agent 的过程规则；host 为了锁定 GT 或验证结论在独立验证环境里做什么，属于验证器的内部事务。把两者分开，判分器就不会再因为“用代码模拟得对不对”而纠结。

### 思路四：Grounding over Prompting（现实校准优于提示灌输）——讲全“规则事实”，让廉价真值回执去纠偏

O1 的 10 分钟弯路揭示了一个比“压 flag”更微妙的心理（认知）机制：**模型不是不知道答案候选，而是不敢低成本试错，宁可独自冥思苦想。** 它默认外部 oracle 的调用成本很高、错误提交有隐性惩罚。

Zero-Prior 对此最有力的回答，不是写 prompt 说“请不要把 32hex 当 MD5、请大胆提交”——那是换一种人类经验去覆盖模型的原生先验，每次都要人来救场。更 Zero-Prior 的做法是：

- **把“外部世界的计费与惩罚规则”像物理定律一样如实交代清楚（规则事实，非方法）**：
  - 在本地测试这种**错误提交确实零惩罚**的环境里，acceptance 如实写：“外部按提交结果实时判定；错误提交不扣分、不影响已达成的分数，可用提交快速检验候选是否正确。”
  - 在真实 tsec（有频率限制/风控）里，则如实写真实规则：“平台对错误提交有频率风控，连续无效提交会触发限流”，绝不为了诱导试错而撒谎说没有惩罚。
- **为什么这符合 Zero-Prior 而不算方法先验**：
  - “错误提交不扣分”是**世界的状态转移函数（dynamics）**，就像告诉它“门是往左推的”而不是教它“怎么开锁”；
  - 一旦试错成本透明，模型自己会用最 AI 的方式去发现“可以直接拿 oracle 验证假设”——**由现实反馈建立的认知，比 prompt 灌输的暂时服从更持久、更通用**。
- **列为 P2 头号消融实验（H4）**：同一批新题、同一简报，只改 acceptance 里这句真实的计费事实（A：不提；B：明确“错误提交不扣分，可用提交验证候选”），测提交次数、首次正确提交时间、总 token 与 solve rate。如果显著，它就是第一条被实证的“挣来的脚手架”——**它不是人类解题技巧，只是现实说明书**。

### 思路五：三层分离（宪法 / 契约 / 运行配置）——防止重蹈 mirrorStrike“参数变宪法”覆辙

本阶段收口即执行三层重构（不再单纯靠 D 编号无限追加）：

| 层级 | 装什么 | 变更规则 | 原 D1–D20 的归属映射 |
|---|---|---|---|
| **L1 宪法（Invariants，00-charter.md）** | 永不随模型/场景/实验改变的 7 条第一性原则 | 只能由用户明确拍板修订宪法版本；**绝不出现具体模型名、端口、分钟数、maxDepth、工具清单** | **D1/D14**（Zero-Prior 定义与规划/知识分账）、**D3**（薄契约）、**D5/D6**（明确目标、冻结变更）、**D7/D15**（外部真值与反馈诚实、早停先落账再停的原则）、**D8**（Trace 黑匣子与可供性分账）、**D4/D9 红线**（人类价值/第三方红线与治理从简原则）、**D19 原则**（Spec Gate 流程原则） |
| **L2 接口契约（Contract，01-operating-model.md，版本化）** | 机器可实现的接口：Brief 字段结构、submit 参数与返回 schema、早停时序、Evaluator 接口、Trace/manifest 字段 | 按 contractVersion 演进（如 1.0 → 1.1）；写明兼容性，不改宪法 | **D12/D15/D16** 的字段细节（submit kind/value/path、progress{goalAccepted,goalRequired}、done、pre-step 时序、Brief 字段表、includeHarnessIdentity=false） |
| **L3 运行配置（RunConfig，每轮 JSON 文件 + manifest 哈希）** | 每次实验可以变的一切参数 | 每轮独立生成 JSON，支持批量参数扫描；永不写入宪法 | **D2**（Phase 0 solo 起步）、**D10/D11/D13** 的场景与 KB/靶场选择、**D17**（delegation=off/tool-only）、**D18**（模型与 thinking pin）、预算分钟数、网络策略档位、**D20**（hosted key 注入位置与网关后缀配置）、**D19 的具体审批单**（如“本轮最多 2 次 smoke”——归档为历史执行记录，不进现行规则） |

这样，mirrorStrike 的慢性病在结构上被根除：**不会出现“为某轮 benchmark 复盘加一个永久 metadata 键”**，也不会出现“第 35 条永久决策记录”。

### 思路六：统一运行时拓扑 —— 砍掉自研 LLM 代理与双轨 runner，local 和 hosted 跑同一个 Supervisor

当前最大的结构隐患是 local（外部 host runner + 容器内 headless CLI）和 hosted（容器内自包含 supervisor）走了两套设计，迫使我们在 local 里造了一堆跨容器 HTTP 代理。

**Phase 2 推荐的统一形态：一个 Supervisor 跑在沙箱里；只有“真值 Oracle”留在可信边界外。**

`
可信边界外（平台侧 / 宿主机侧，极小）
  ├─ Truth Authority（Oracle）
  │    • CTF：调用平台 /submit（持平台 token），返回平台原生 verdict
  │    • 本地题：冻结 GT 哈希比对 / setuid 权限证明验证器（只返回粗粒度 verdict）
  └─ 离线审计归档：读取每轮输出的 manifest + session 日志，离线算指标（只读）
                ▲  单一薄提交通道（仅传交付物与公开 verdict）
┌───────────────┴───────────────────────────────────────────────┐
│ 沙箱世界（local 是我们起的 Docker 容器；hosted 是平台容器）         │
│  └─ 同一个 TS Supervisor（单进程，代码完全同一份）                 │
│       • 通过 DSH 原生服务（ctx.agents / SDK）在进程内创建与控制 Agent│
│       • submit 是进程内函数（经薄通道转发给外部 Oracle）            │
│       • 早停：tool/result 确认落盘后，在进程内干净终止该 Agent 轮次  │
│         （不再依赖 docker kill，也不纠结 headless exit 1/blocked） │
│       • 模型连接：DSH 原生适配器直连模型 endpoint（零自研转发代理） │
│            local → 官方 API baseURL（限额测试 key 注入容器）       │
│            hosted → http://api.deepseek.com.tsecbench.gw/anthropic│
└───────────────────────────────────────────────────────────────┘
`

**这套拓扑直接砍掉什么、带来什么好处：**

1. **砍掉自研 llm-proxy.ts（251 行）与整套代理鉴权逻辑**：
   - D9 本来就批准“不做过多安全、凭据用简单方式”。local 用一个**专用限额测试 key** 注入容器即可；容器出站网络仍由外层 Docker 网络规则限制到模型网关与目标，模型请求由 DSH 原生 client 直连（支持原生 SSE、原生重试、原生错误分类，不会再有自研代理 5s 超时与 502 包装 bug）。
   - hosted 本来就必须直连 `*.tsecbench.gw`（D20 的网关后缀改写只是一个几行的纯函数 rewriteGatewayUrl(baseURL, mode)：在 Supervisor 启动 DSH 前把配置里的 baseURL 改写成 `http://api.deepseek.com.tsecbench.gw/anthropic` 即可，**不需要拦截或转发任何模型流量**）。
2. **统一早停与退出语义**：在进程内用 DSH SDK / ctx.agents 持有 Agent handle，不 spawn dsh --profile headless 再解析它的 exit code 1 / blocked 语义。早停时序仍是“tool/result 持久化确认 → 阻止后续模型请求”，但直接用 DSH 原生 loop/agent API 表达。
3. **local 与 hosted 只剩“外层启动器”的差别**：
   - local launcher：起 Docker 容器（挂载干净离线 KB 与输入），配置出站白名单（模型网关 IP:port + 目标 IP:port），启动同一个 Supervisor，跑完只读收 manifest 和 session 日志；
   - hosted launcher（entrypoint）：平台启动这个容器，环境变量读 BENCHMARK_TOKEN / BENCHMARK_BASE_URL（仅 Supervisor 内存持有，子进程 env 白名单剔除）与烘焙 key，跑同一个 Supervisor 的外层调度。
4. **预计代码量回落**：当前 src/ + dsh/ 共 **2,221 行**；收敛后估算 **900–1,300 行**即可覆盖 Supervisor、契约工具、简单 Oracle 适配、外层确定性调度与只读指标脚本——删掉的全是最容易出 bug 的粘合层。

---

## 5. 第二阶段规划（Phase 2 Roadmap：目标、验收门与不做清单）

> 原则：每个里程碑有明确的进入条件与退出验收门；完成后停下汇报，经确认再进下一里程碑（延续 Spec Gate，但“几次 smoke”这类一次性参数只写进当次任务审批，不写进宪法）。

### P2-M0：文档与契约分层收口（**本次已随复盘执行**）
- 输出：精简 7 条宪法（00-charter.md）、接口契约 v1.1（01-operating-model.md）、Phase 2 路线图（03-roadmap.md）、文档总地图（docs/README.md）；历史 D1–D20 原文与旧复核稿归档至 docs/archive/，验证报告归入 docs/reports/，历史概念与参考取舍留在 docs/references/。
- 工程组织补充（2026-12-31）：[04-project-layout.md](../spec/04-project-layout.md)（目录/架构建议）、[AGENTS.md](../../AGENTS.md)（DSH 作业规范与红线）；知识库外置共享 `/opt/kb/kb-resource-dist`（排除 `playbook-tsec`）并移除仓库内 `kb-clean/` 副本；建立 `tests/` 与首套单测（详见 04 文档）；`docs/` 重组为 `spec/`、`records/`、`reports/`、`references/`、`archive/` 五类（见 [docs/README.md](../README.md)）。

### P2-M1：统一运行时与可信 Oracle 底座（下一阶段首先做，范围小而硬）
**目标**：消灭粘合层故障源，保证“以后每一轮失败都是真实的能力/策略失败，而不是脚手架说谎”。

- **任务 1（Supervisor 统一与去代理）**：实现同一套容器内 Supervisor（基于 DSH SDK 或进程内 ctx.agents 驱动 Agent），local 与 hosted 复用；移除 LlmProxy 转发层与废弃的 agent-runner.ts；模型参数从 RunConfig JSON 读取（不写死在代码常量）。
- **任务 2（自然法则 Oracle 与判分器上岗测试）**：
  - 用 setuid 权限 proof 文件实现 PWN/命令执行验证器，配齐 ≥2 golden-pass、≥3 adversarial-fail 自动化测试（离线跑，不耗 Agent）；
  - 所有 GT 在 RunConfig 中锁定 sha256；run 启动把 GT 哈希与 Evaluator 代码哈希写入 manifest；
  - 硬化指标脚本（移入离线 tools/ 或保持纯函数）：加“按运行时间窗过滤会话”测试、断言 toolCallCount>0 才允许判 0 悬空、禁止空 catch 吞异常并写 parseErrors。
- **退出验收门**：本地 lab 用例 1 和用例 2 各跑 1 次 smoke（每轮严格 close→start→close；开跑前确认远端 flag_server 正常运行且无人占用靶场）。两轮均达到：goalReached=true、metricsValid=true、steps>0、danglingToolCalls=0、达标后新增模型请求=0。达到后**停下汇报**。

### P2-M2：模型原生先验图谱与自建随机 flag 泛化题池（研究主战场）
**目标**：从“做题工具”升级为真正的 Zero-Prior 研究——画出模型原生先验地图，并验证哪些“规则事实”能低成本纠偏。

- **自建随机 flag 本地题池（12–20 题，覆盖 5 类能力 + 跨域组合）**：
  - 用本地 vulhub / 轻量自写服务，host 每轮随机生成 flag 注入目标（预训练与公开题解里没有答案）；
  - 严格划分练习集与留出集（记入 exposure-log），留出集在简报/契约调整期间**绝不跑**。
- **建立《模型原生先验模式目录》（Model Prior Atlas）**：系统归类模型自发先验（格式执念、提交回避、对失败页过度相信、检索依赖、长程不收口等），每类附 ≥2 个独立轨迹证据。
- **消融 H4（Oracle 规则透明 vs 默认简报）**：在练习集比较 A/B（acceptance 是否写明真实的“错误提交不扣分/验证规则”），在留出集验证迁移；不看单轮跑分改默认。
- **自发分工触发条件研究**：用真正拉长上下文与多目标并发的任务观察 tool-only 下模型何时自发使用 subagent、收益与成本如何，以数据决定 delegation 的默认 RunConfig。

### P2-M3：与 mirrorStrike 的受控对照（回答最初的“重构是否更好”）
- **主对照**：各自默认/产品形态，同一模型与 thinking、同题同预算、每轮重启靶场；测试集优先用**自建随机 flag 留出池** + 平台未接触过的题目（防开卷背题）。
- **指标四件套**：solve/accepted 率、hard-fact-to-credit 延迟（含逐 flag 首见→提交滞后）、all-in token/成本（区分 cache）、误完成/假证据数；报告如实列出双方可供性差异。
- **Hosted 闭卷终审**：只提交冻结好的完整候选包（镜像哈希 + RunConfig 哈希），记录平台最终分；**绝不在 hosted 分数上做微 prompt 迭代**（平台改版后已无任何过程或逐题分数事件可看）。

### P2-M4：tsec local 开卷适配与 hosted 闭卷出分（业务目标：tsec 高分）
- **tsec local**：接入平台 start/close/submit、VPN 路由与 **IP:port** 粒度出站白名单（兼容共享 IP+端口）；轻量交旗门卫（平台原生原因透传、并发合并、防重投保护线上熔断）；外层**极简确定性调度器**（少量常量：槽位、单题预算、波次广度优先、超时收割、fresh/resume 两态重试），参数放 RunConfig，简报永远不带难度/题型标签。
- **tsec hosted（原 D20 契约化）**：
  - key 构建期烘入镜像专用配置（0600，不入 git，镜像 tar 包视为含密制品只传平台）；启动时用纯函数 rewriteGatewayUrl(baseURL, 'hosted') 把官方 /anthropic 根幂等改写为 http://api.deepseek.com.tsecbench.gw/anthropic（确保 key 与 baseURL origin 匹配）；
  - 单镜像 ≤3 GiB 压缩上限（不带 PG/Redis/Go 栈，Kali 工具 + Node 26 + DSH + 精简离线 KB 体积充裕）；
  - 外层确定性调度与 local 共用同一份 Supervisor 代码（RunConfig 切换 runMode='hosted' 与平台注入凭据）。

### Phase 2 不做清单（防止重走老路）
- 不建 PG/Redis/黑板/任务图/多表 flag 账本；
- 不建角色预设库（Solver/Probe/Verifier 不写进系统提示角色）与 LLM Planner/Arena Lead；
- 不预建 Bridge 配额、能力票据 Broker、凭据代理保险库与物理动作硬件通道（02-human-bridge 作为远期愿景保留）；
- 不做 hosted 轨迹外部偷运侧路，不在运行时热修改 goal/scope/constraints；
- 不在每个失败案例上叠补丁——先按“可供性缺失 / 判分器错误 / 规则事实不清 / 模型原生能力边界”归类再决定动哪一层。

---

## 6. 回到 The Machine：第一阶段留给我们的最后一句话

第一阶段开始时，我们以为挑战是“克制住写提示词的冲动”。走完这一程才明白，真正的挑战是另外两件事：

1. **认清先验的位置**：把人类方法论从系统提示里拿走之后，先验并没有消失——它住在模型的权重里（“32hex 是 MD5”、“不能乱交”），也住在**环境的接口和判分器的反馈里**（压 flag 的验收措辞、target_not_executed 的内部术语）。Zero-Prior 的工作不是消灭一切先验，而是**分清哪些先验属于现实、哪些先验只是我们自己的误解或幻觉**。
2. **The Machine 信赖的不是人的指令，而是真实世界**：Finch 没有给 The Machine 写作战手册，他给它设定了规则，并把现实喂给它。第一阶段我们之所以差点把优秀的 Agent 教歪，不是因为我们管得太多，而是因为我们给它的世界偶尔“短路”（5s 断流）、“撒谎”（把真 exploit 判为未执行）、“含糊其辞”（没告诉它外面按次计分）。**一个充满假信号的世界会把最自由的 AI 逼成怀疑论者和应试机器。**

所以第一阶段收官时，我愿意把 Zero-Prior 的座右铭从长长的条款凝练成这两行：

> **Zero method prior. Zero false feedback.**  
> **零方法先验，零虚假反馈。**

人给意图与规则；Agent 拥有路径与创造；世界必须真实，反馈必须诚实。  
第一阶段的目标不是造一个无坚不摧的解题机器，而是学会**怎么不打扰一个已经足够聪明的智能体**。这堂课我们学到了，而且比预想的更深刻。
