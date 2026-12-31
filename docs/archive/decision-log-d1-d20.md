# 历史决策记录 D1–D20（原文归档）

> 状态：历史确认记录（2026-12-30 至 2026-12-31 用户逐条确认）。
> 自 2026-12-31 第一阶段收口起，为避免“宪法膨胀”，现行规范拆分为三层：
> - 宪法不变量：../00-charter.md（v2.0，7 条）
> - 接口契约：../01-operating-model.md（v1.1）
> - 运行参数与一次性执行授权：每轮 RunConfig / manifest，以及本归档记录（如 D19 中已完成的一次性 smoke 次数审批）。
> 本文件原文不再修改，供追溯任何决策当时的确切措辞。归属映射表见 ../00-charter.md。

---
## 已确认决策记录（D1–D20，全部于 2026-12-30/31 由用户确认）

> 规则：D 系列只记录用户明确确认的决定；新想法先在讨论/复核文档中作为提案，经用户确认后再追加编号，严禁在正文其他位置混入未确认的平行状态机或基线。

### D1 — Zero-Prior 的定义
- **决策**：采用“零方法先验、非零现实/价值先验”。清零人类解题流程、角色和自证模板；保留现实反馈、价值/法律/授权、外部验收和人类桥。
- **补充澄清（D14）**：清零的是 host 强加的**规划与编排**，不是世界中的可检索知识（**规划归 Agent，知识归世界**）。

### D2 — 先 Operative，后 Machine
- **决策**：先做最小 Operative（一个意图、一个世界、一个 Agent、Trace/Evaluator/Bridge）；Machine 作为后续的协调/注意力层。第一版不做 Feed、多 Agent 编排器、长期全局记忆、Arena 调度，但接口为未来事件驱动/多 Operative 留空间。

### D3 — 薄外部契约，不保留内部过程契约
- **决策**：保留 Intent / Evaluator / Trace 等外部契约；不把 Claim / Evidence / Verdict / Role / Episode 等内部过程概念放进内核。Result 格式由 Evaluator 适配器定义；Agent 内部过程自由。

### D4 — Human Bridge 是真正的 Machine 接口
- **决策**：Human Bridge 按真正的 Machine 接口设计，包含物理世界动作（长期愿景）。Phase 0 封闭实验默认关闭或纯人工外部协助，benchmark 不伪造授权。

### D5 — 明确目标、行动前一致与意图内自主（Explicit Goal, Open Path）
- **决策**：goal **不允许开放式**，必须是明确目标或评判标准（CTF：n 个 flag 或可验证 exp/poc；渗透：可量化指标或可评判标准），且 **goal/acceptance 在行动前与人达成一致**。`deliverable` 只写交付什么（技术无关），不写做法。达成一致后 Agent 在意图与约束内自主行动，运行中不自改或降低目标。

### D6 — 约束与范围运行期冻结、停机变更
- **决策**：scope 与 constraints 在任务期间**冻结**，或**任务停止后**修改；**暂不考虑执行期热修改**。每个 Run 绑定不可变 `scope_hash`；scope 用可机器判定的静态规则谓词集表达；运行期扩 scope 经登记后停机修改并恢复/新建 Run，审计按快照分段判定。

### D7 — Evaluator 结果反馈纪律与终态规则
- **决策**：反馈只给**结果状态**（判据状态、进度），不给**解法路径**；flag 错误若能区分原因则同步反馈原因与进度（细化见 D15）；验证优先隔离环境重执行（接口约定属机器契约非方法先验）；非 flag 渗透在 benchmark/靶场满足独立重放与量化标准后可全自动 `delivered`，真实客户环境需人类确认（`ready_for_review → delivered`）；结果达标即早停（精确时序见 D15）；oracle 不可用返回 `verification_unavailable` 而非 `rejected`。

### D8 — Trace 黑匣子与能力可供性分账（从简落地）
- **决策**：Trace 在 host/沙箱边界 out-of-band 记录，默认不注入 Agent 上下文；区分模型层回放、隔离重执行与事后重建。清零方法先验，给足并公开声明能力可供性；实验测“模型内部经验之上外加显式脚手架的边际收益”。v0 优先复用 DSH session 日志与基础日志，可供性以被动 run manifest 记录。

### D9 — 安全治理最小化与 Bridge v0 简化
- **决策**：暂不考虑 Bridge 配额配置；暂不预建凭据出口代理注入、复杂能力票据/Broker、多层防纠缠计算等重型安全机制（凭据优先可丢弃临时/靶场凭据）；**第三方/社工类 Bridge 请求一律禁止**；重型安全与治理机制按 Earned Scaffold 在暴露具体风险时再补。

### D10 — Kali 统一离线环境（脚手架与先验分账）
- **决策**：Agent 运行于 Kali（参考 mirrorstrike-container base 工具面并剥离旧项目层，Node 满足 DSH engines：^24.22.3 || >=26.13.1）。**不设 performance/clean 双档，统一 tsec 口径：无联网、无搜索**。离线知识库使用 `/opt/kb/kb-resource-dist`，**默认剔除 `playbook-tsec`**，作为声明过的脚手架并在 manifest 记录。clean 口径 = 离线 + 无 benchmark hints + 无跨题数据。

### D11 — 场景范围：CTF（在线，tsec 高分）+ Pentest（多层/真实，长程）
- **决策**：CTF 以 tsec benchmark 高分为当前业务目标；Operative 负责单题，外层确定性调度另行处理（简报不含难度/题型标签）；Pentest 面向多层靶场或真实环境（长程、1+ flag 或权限/数据目标；lab 用 proof token，真实环境人类确认）；本地靶场 T4 用例 1 = 1 flag、用例 2 = 3 flags（总 5），每轮 close→start。

### D12 — submit 作为 DSH 工具（提交口与早停）
- **决策**：`submit` 做成 DSH 工具，参数含 `kind`（见 D16 扩展）与 `value / path / note`；返回外部 verdict/reason/progress；host 持有平台 token 与评分/重放；达标触发早停（严格时序见 D15）；工具描述只说明交付方式、不提供方法建议。

### D13 — 本地靶场 API 与 T4 接入约定
- **决策**：本地 lab API base `http://192.168.52.102:8888`，`unique_code=pentest-vulhub-lab-01`；双头鉴权；每轮严格 close→start；flag 提交 `POST /openapi/v1/challenges/submit` JSON {unique_code, flag}（源码确认精确匹配 `flag{xxxx}`，409 duplicate，每 flag 100 分）；token 仅 host 运行时环境变量注入；Agent 容器网络只放行入口 8080，拒绝 API 8888、内网 bridge（172.30/172.31）与公网；靶场拓扑/攻略 host-only。

### D14 — 规划归 Agent，知识归世界（Q1 确认）
- **决策（2026-12-31 确认）**：Zero-Prior 清零的是 host 强加的**规划与编排**（流程、角色、步骤模板、目标拆解脚本），不是世界中可被 Agent 自行检索的知识（**规划归 Agent，知识归世界**）。
- **知识分层**：① 工具/协议参考（man/API/字典）；② 通用漏洞参考（vulhub、Vulnerability-Wiki、nuclei 模板等公开参考资料）；③ **benchmark 定向策略蒸馏**（如 `playbook-tsec` 中按 tsec 失分复盘写的专项套路/交旗纪律/专项 oracle——默认排除，若测试则显式作为对照实验变量并记入 manifest）；④ 题目答案/拓扑/内嵌攻略（永远排除）。

### D15 — 计分事实与早停时序契约、submit 反馈收敛（Q2/Q4 确认）
- **决策（2026-12-31 确认）**：
  1. **计分规则事实写进 acceptance，提交流程由 Agent 自定**：告诉模型“外部按每次成功提交的交付物独立计分，未提交不计分；返回 done=true 表示目标已达成”属于现实先验；不规定“每次发现必须立即停手提交”等流程。
  2. **早停时序**：平台确认达标后，先正常返回 HTTP 响应与工具结果（含 verdict=accepted, done=true），让 DSH 将 `tool/result` 持久化到 session 日志；再在**下一次模型请求发出前**阻断循环（如通过 DSH 文档化 `agent/pre-step` 钩子对目标 agent 返回 `{ kind: 'reject' }`）。**禁止在工具响应前 docker kill**；达标后新增模型请求数必须为 0。
  3. **submit 返回字段**：
     - `verdict`：`accepted / rejected / duplicate / already_rejected / rate_limited / verification_unavailable`；
     - `reason`：如 `wrong_flag / duplicate_accepted / already_rejected`；
     - `progress`：含 `goalAccepted`（本任务已 accepted 数）与 `goalRequired`（Intent 的 goalFlags），可附平台 `platformCorrect / platformTotal`；消除以平台总数当分母的歧义；
     - `done`：goalAccepted >= goalRequired 时为 true。
  4. **轻量交旗门卫（host 内存 Map/Set + 可选 JSONL）**：本 Run 内平台已判错的相同字符串由 host 直接回 `already_rejected`（不打平台，保护线上熔断额度）；同时在飞的相同字符串并发合并；accepted 去重；429 退避；5xx/网络错误幂等重试有限次后回 `verification_unavailable`。门卫状态随每轮新 Run 重新初始化（对应平台 start 重置账本）。

### D16 — 简报 v1 与 submit kind、身份与挂载口径（Q4 确认）
- **决策（2026-12-31 确认）**：
  - **简报 v1 只含**：`goal / acceptance / deliverable / scope / constraints / budget / submission / data`（模板见 01-operating-model.md）。删除工具清单复述、删除平台控制面 IP:port（改由网络层静默阻断，scope 用正向白名单）、不硬编码 `flag{...}` 答案外壳、KB 只写中性挂载根路径；简报不含难度/题型/拓扑提示（必要的授权 scope 除外，并在 manifest 如实声明）。
  - **submit 的 kind**：扩展为 `flag | answer | artifact | report`（增加 `answer` 支持口令/结论类字符串）。
  - **系统提示**：关闭 `includeHarnessIdentity`，保留中性 `personaPrefix`；DSH 工具自带的 bash/jobs 运行契约说明保留并记入 manifest 的 priorAudit。
  - **离线 KB 挂载路径**：在容器内统一挂载到中性路径 `/opt/kb`。

### D17 — 子代理实验条件显式化（Q3 确认）
- **决策（2026-12-31 确认，选 B）**：把委派能力作为显式实验条件记入 manifest：
  - `delegation: off`：强制 solo（固定基线）；Stage 0.5 契约修复验证保持 `off` 以便与原 Stage A 对照；
  - `delegation: tool-only`：开放 DSH `tool-subagent`、`maxDepth=1`、子会话继承允许的工具面，**简报和 prompt 里完全不提“可以派子代理”**（**提供能力，但不宣传能力**），观察模型自发分工。
  - **Stage 0.6 离线多类型任务起默认采用 `delegation: tool-only`**（本次 Stage 0.5 不在范围内）。

### D18 — 模型与推理参数显式 pin（Q5 确认）
- **决策（2026-12-31 确认）**：显式固定 `provider=deepseek-official`、`model=deepseek-flash`、`reasoningEffort=high`，不依赖 profile 隐式默认；上游 `baseURL` 作为显式运行参数写入 patch/环境并记入 run manifest。

### D19 — Spec Gate 工作协议与当前 Stage 0.5 授权边界（Q6 确认）
- **决策（2026-12-31 确认）**：正式采用 **Spec Gate**：默认流程为 讨论/提案（写文档） → 用户确认编号 → 实现/运行 → 结果复核写文档。在方案讨论阶段，用户说“继续”默认细化方案。
- **当前批准的唯一实现范围（Stage 0.5）**：仅实施 §7.3（现 03-roadmap.md）的六项契约修复，完成后最多运行 **2 次本地靶场 smoke**（用例 1、用例 2 各最多 1 次，每轮严格 close→start→close），随后**立即停下汇报**，不自动展开大样本实验或 Stage 0.6。

### D20 — Hosted 模型 key 打包进镜像与网关后缀改写（Q9 确认）
- **决策（2026-12-31 确认）**：hosted 模式模型 key **打包到镜像里**（构建期烘焙）；必须**正确处理 API 网关后缀修改**。
- **实现约束（纸面契约）**：
  1. **key 与 baseURL 成对一致**：DSH 的 `deepseekAuth` 仅在请求 origin 与配置 `baseURL` origin 匹配时释放 key；因此烘焙 key 的同时，必须把 `baseURL` 配置成网关地址，使请求发往网关时携带同一配置 key。
  2. **网关后缀改写规则（对齐 tsec gateway.py，启动时幂等执行）**：以官方 Messages 根 `https://api.deepseek.com/anthropic` 为基准——hostname 追加 `.tsecbench.gw`（若已带则幂等不重复加）、scheme 归一 `https→http`（网关为明文通道）、保留路径（如 `/anthropic`）与显式端口/查询。结果形如 `http://api.deepseek.com.tsecbench.gw/anthropic`。仅在 hosted 运行模式开启该改写（可用显式环境开关如 `ZP_RUN_MODE=hosted` 或检测平台注入的 `BENCHMARK_BASE_URL` + 模式配置；local 不开启，直连官方或指定 baseURL）。
  3. **安全边界**：烘焙 key 后镜像 tar 包**含敏感凭据**，仅上传至 tsec 平台受信仓库，不在公开渠道分发；本地 local 开发默认不加载该 hosted 专用烘焙 key（使用独立 env 文件/环境变量隔离）。

