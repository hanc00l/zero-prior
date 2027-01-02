# Zero-Prior 文档总地图与规范

> 本文件是 `docs/` 唯一总入口。面向 DSH Agent 的作业规范见 [../AGENTS.md](../AGENTS.md)（含四条绝对红线与源码 ≤500 行硬指标）。  
> 最近整理：2026-12-31 —— 按 **spec / records / reports / references / archive** 五类重组；旧路径迁移见 §5。

## 1. 目录结构

```text
docs/
├── README.md                            # 唯一总入口：地图 + 文档规范
├── spec/                                # 现行规范（Normative，实现与验收依据）
│   ├── 00-charter.md                    # L1 宪法 v2.0（7 条不变量）
│   ├── 01-operating-model.md            # L2 接口契约 v1.1
│   ├── 02-human-bridge.md               # L1 原则补充 + 远期愿景
│   ├── 03-roadmap.md                    # Phase 2 路线图与验收门
│   ├── 04-project-layout.md             # 工程组织与架构（P2-M1 实施依据）
│   ├── 05-p2-m2-research-plan.md        # P2-M2 研究方案（真实靶场版）
│   ├── 06-p2-m3-plan.md                 # P2-M3 受控对照方案草案（含 P2-M4 前置评估；暂缓/待批准）
│   ├── 07-paradigm-I-blackboard-zero.md # 范式 I（Blackboard-Zero）研究设计蓝图（用户选定方向；实验待批）
│   └── 08-tsec-minimal-system.md      # tsec 最小系统（local/hosted）理念与框架设计（V1–V2 已验证，V3/V4 待批准）
├── records/                             # 非规范记录（可追加更新）
│   ├── phase1-retrospective-and-future.md  # 第一阶段总结、审计与 Phase 2 构想
│   ├── exposure-log.md                  # 本地题接触记录（防过拟合）
│   ├── target-ops-log.md                # 本地靶场运维记录（启停/重置/换 flag；不含凭据）
│   ├── model-prior-atlas.md             # Model Prior Atlas（模型原生先验模式目录，初版；含审查降级勘误）
│   └── nonhuman-perspective-and-blackboard-architecture.md # 非人类视角思想与 Blackboard 运行时本体记录（最新）
├── reports/                             # 实证报告（只增不改；勘误写文首）
│   ├── phase0-stage-a-results.md        # Stage A（用例 1/2 首轮）
│   ├── phase0-stage05-results.md        # Stage 0.5 与代理修复
│   └── phase0-stage06-results.md        # Stage 0.6 离线多类型任务 O1–O4
├── references/                          # 背景与资料路径（非契约）
│   └── prior-art.md                     # 缘起、取舍、历史概念映射与本地资料路径
└── archive/                             # 历史原文（不可变；冲突时以现行规范为准）
    ├── decision-log-d1-d20.md           # D1–D20 决策原文
    └── review-v0.9-and-next-plan.md     # v0.9 只读复核底稿
```

## 2. 阅读顺序

1. 先读 [../AGENTS.md](../AGENTS.md)（作业红线）与本文件（文档地图）。
2. 现行规范：[spec/00-charter.md](spec/00-charter.md) → [spec/01-operating-model.md](spec/01-operating-model.md) → [spec/03-roadmap.md](spec/03-roadmap.md) → [spec/04-project-layout.md](spec/04-project-layout.md)；[spec/02-human-bridge.md](spec/02-human-bridge.md) 为长期愿景补充。
3. 了解背景与复盘：[records/phase1-retrospective-and-future.md](records/phase1-retrospective-and-future.md)、[records/exposure-log.md](records/exposure-log.md)。
4. 查证实证结果：[reports/](reports/)。
5. 考古历史：[archive/](archive/)；**不得**把其中的旧字段、旧参数、一次性审批或旧路径当作现行约定。

## 3. 文档清单

### 3.1 现行规范（spec/）

| 文件 | 层级 | 内容 |
|---|---|---|
| [spec/00-charter.md](spec/00-charter.md) | L1 宪法 v2.0 | 一句话宪法、**7 条不变量**、三层分离规则、D1–D20 归属映射、非目标（无运行参数） |
| [spec/01-operating-model.md](spec/01-operating-model.md) | L2 契约 v1.2 | Brief 纯动力学 acceptance 规范与豁免、机制透传评价最小、门卫第 6 条 unavailable 不污染 rejectedSet、三态 Evaluator 映射层夹具、RunConfig/Manifest v1.2 字段、paradigm/priorLedger 先验分账、Report-as-Code 与脱敏边界 |
| [spec/02-human-bridge.md](spec/02-human-bridge.md) | L1 原则补充 + 远期愿景 | Human Bridge 六能力、协议与物理动作愿景、Phase 0 关闭与第三方红线边界 |
| [spec/03-roadmap.md](spec/03-roadmap.md) | Phase 2 路线图 | P2-M0～M4 里程碑、退出验收门、tsec 双形态既定约束、不做清单 |
| [spec/04-project-layout.md](spec/04-project-layout.md) | 工程组织与架构 | 仓库边界、推荐目录与模块分层、质量门、KB 外置、现有→目标迁移映射；P2-M1 已按此实施 M1a/M1b |
| [spec/05-p2-m2-research-plan.md](spec/05-p2-m2-research-plan.md) | P2-M2 方案（v0.2，已执行） | 真实靶场版：pvlbench 批次与运维、Model Prior Atlas、H4 消融、自发分工观察、暴露限制；**不自建题池** |
| [spec/07-paradigm-I-blackboard-zero.md](spec/07-paradigm-I-blackboard-zero.md) | 范式 I 研究设计蓝图（方向已选定，实验待专项批准） | Blackboard-Zero 环境纯化（include 白名单/零 KB）、去记忆化题源约束、P0/P1/P2 纯动力学三臂、盲标指标与 Report-as-Code |
| [spec/06-p2-m3-plan.md](spec/06-p2-m3-plan.md) | P2-M3 方案（草案；暂缓/待批准） | mirrorStrike 受控对照设计、就绪度、任务集限制（无未见留出）、P2-M4 前置评估与审批点；用户 2026-12-31 指示暂不进行下一阶段对比试验 |
| [spec/08-tsec-minimal-system.md](spec/08-tsec-minimal-system.md) | tsec 最小系统设计（V1–V2、R0 已落地；KB 自 2027-01-02 默认关闭；V3/V4 待批准；hosted 镜像暂不构建） | 面向 CTF/tsec 场景（外部评价由用户判定）：平台原生契约 vs mirrorStrike 私有策略区分、单点持密拓扑、local 子容器 / hosted 直跑双后端、极简无难度槽位/波次调度、纯动力学 Brief、**KB 默认关闭**（2027-01-02；显式 `--kb` 启用时排除 `playbook-tsec`）、origin/target/host 角色、长期 AI-vs-AI 只保留视野 |

### 3.2 非规范记录（records/）

- [records/phase1-retrospective-and-future.md](records/phase1-retrospective-and-future.md)：第一阶段全量复盘、实验台账（含作废轮）、代码/文档审计、**六个新思路**与 Phase 2 构想。
- [records/exposure-log.md](records/exposure-log.md)：本地题接触记录；入表题目只作**练习集**，不作泛化留出证据。
- [records/target-ops-log.md](records/target-ops-log.md)：远端 pvlbench 运维记录（启停、重置账本、换 flag、只读状态核对）；不含 token/flag 明文。
- [records/model-prior-atlas.md](records/model-prior-atlas.md)：Model Prior Atlas 初版（P-01–P-08 编码表、证据/反例、状态与更新规则）。
- [records/nonhuman-perspective-and-blackboard-architecture.md](records/nonhuman-perspective-and-blackboard-architecture.md)：非人类视角思想再探讨（放弃考试裁决、上下文真实性/动力学 vs 策略、自我连续性与桥）与 Blackboard 运行时本体实现记录（桌面脚手架污染实证、promptPurity、Bridge v0/recall/fs 原语）。
- [records/origin-target-and-zero-prior-direction.md](records/origin-target-and-zero-prior-direction.md)：2027-01-01 方向共识（The Machine 号码=origin、target=flag、host 只做后勤与契约；KB 保留；recall/fsPrimitives 开启、`/persist` 与 Bridge 默认关；长期 AI-vs-AI 只保留视野；外部评价与目标达成由用户判定）。

### 3.3 实证报告（reports/）

| 文件 | 覆盖阶段 | 备注 |
|---|---|---|
| [reports/phase0-stage-a-results.md](reports/phase0-stage-a-results.md) | Stage A 首轮（用例 1/2） | 文首含 2026-12-31 只读复核勘误与 KB 挂载路径口径勘误 |
| [reports/phase0-stage05-results.md](reports/phase0-stage05-results.md) | Stage 0.5 契约修复 + P-Proxy 代理修复 | 记录 pre-step 干净早停、Node 26 默认 5s socket timeout 根因、case2 3/3 |
| [reports/phase0-stage06-results.md](reports/phase0-stage06-results.md) | Stage 0.6 离线多类型任务（O1–O4） | 正式轮 4/4 n=1 达成；保留 O1 中止预检轮、O3 验证器污染轮说明；答案明文已脱敏 |
| [reports/p2-m1-readiness-validation.md](reports/p2-m1-readiness-validation.md) | P2-M1.0 技术验证 | SDK JSON-RPC 运行时探针与自然法则 Oracle 夹具（2 阳性 + 4 阴性）结果；A 路线通过 |
| [reports/p2-m1-acceptance-results.md](reports/p2-m1-acceptance-results.md) | P2-M1 验收 smoke | 精简题集：lab-01（3 flags）与 lab-04（1 flag）均达成；metricsValid、0 悬空、0 达标后模型步；M1a/M1b 完成，M1c/M1d 见下条 |
| [reports/p2-m1-oracle-metrics-results.md](reports/p2-m1-oracle-metrics-results.md) | P2-M1c/M1d 结果 | 自然法则 Oracle 接入 stage06 O3（夹具 2 阳性 + 4 阴性）、指标硬化与质量门脚本；O3 真机后续已重跑（见下条） |
| [reports/p2-m1-closure.md](reports/p2-m1-closure.md) | P2-M1 总收口与发布 | M1a–M1d 完成情况、收口校验、`v0.1.0` 发布记录与残余项 |
| [reports/p2-m2-o3-rerun.md](reports/p2-m2-o3-rerun.md) | P2-M2 前置：O3 真机重跑 | 自然法则 Oracle 真机 1 次提交 accepted；metricsValid、0 悬空、0 达标后模型步；n=1 练习集 |
| [reports/p2-m2-convergence-hosted-prep.md](reports/p2-m2-convergence-hosted-prep.md) | P2-M2 前置：目录/配置收敛与 hosted 打包准备 | `src/host/` 拆分/测试归位/`empty/` 移除、配置拆分、网关改写与 Supervisor hosted 接线、hosted Dockerfile 脚手架（镜像未构建）；33 测试通过 |
| [reports/p2-m2-m2a-prep.md](reports/p2-m2-m2a-prep.md) | P2-M2 M2a 准备 | H4 三臂（A/B/B+，修正 Brief v1 已含规则事实）、`lab-02/03` 离线平台 case、平台 answer 路由、提交/时序指标；42 测试通过；未跑 Agent 实验 |
| [reports/p2-m2-run-registration.md](reports/p2-m2-run-registration.md) | P2-M2 运行预注册 | 20 轮批次/臂顺序/预算/止损/无效轮/运维与判定规则（开跑前固化） |
| [reports/p2-m2-smoke-results.md](reports/p2-m2-smoke-results.md) | P2-M2 前导 smoke | lab-02/03 离线平台路径验证通过（各 1 次提交 accepted）；新指标派生正常；smoke 后整库 reset |
| [reports/p2-m2-m2b-practice-results.md](reports/p2-m2-m2b-practice-results.md) | P2-M2 M2b 练习批 | lab-04 A/B n=4 + lab-01 A/B n=1；A/B 各 2/4 与 3/3 解出、0 错误提交；机制未触发、结果方向混合 |
| [reports/p2-m2-m2c-delegation-results.md](reports/p2-m2-m2c-delegation-results.md) | P2-M2 M2c 分工观察 | tool-only 4 轮（lab-04×2 + lab-01 5-flags×2）；全部 0 子代理调用/0 子会话；P-06 强线索 |
| [reports/p2-m2-m2d-confirmation-results.md](reports/p2-m2-m2d-confirmation-results.md) | P2-M2 M2d 确认批 | lab-04/01 新随机实例 A/B 各 1；4/4 解出、0 错误提交；方向与练习批不一致；H4 未确认 |
| [reports/p2-m2-interim-report.md](reports/p2-m2-interim-report.md) | Phase 2 中期研究汇报 | 20 轮总表、H4 未获支持、P-06 支持、Atlas、暴露/限制、下一步建议 |
| [reports/p2-m2-closure.md](reports/p2-m2-closure.md) | P2-M2 收口报告 | 用户确认按真实靶场受限口径收口；交付物、H4/分工/Atlas 结论、预算/运维、发布状态、限制与下一阶段就绪度；P2-M3/P2-M4 暂缓 |
| [reports/self-memory-persistence-results.md](reports/self-memory-persistence-results.md) | 持久自我工作空间（Earned Prior 土壤）实现报告 | 跨会话自记忆 `/persist`、池隔离/互斥/哈希谱系、零 host 文件入土；84 单测 + 跨三轮 Docker 离线探针验证通过 |
| [reports/v1-v2-tsec-minimal-system-results.md](reports/v1-v2-tsec-minimal-system-results.md) | tsec 最小系统 V1–V2 实施与仿真验证报告 | 109 单测、`SubmitServer`/防火墙/hosted 网关最小改造、local 多槽位 Docker 与 hosted 容器 entrypoint 仿真全绿、初始 env 栈秘密擦除与 derive 原生 zstd 修复；未连真实 tsec |
| [reports/a-hosted-image-build-results.md](reports/a-hosted-image-build-results.md) | A 切片：Zero-Prior 专用 hosted all-in-one 镜像构建与验收报告 | 在容器仓库新增专用 Dockerfile（去 PG/Redis/pi-agent/ms 物料、Node26/DSH/BuildKit 0400 key），镜像构建与零挂载仿真通过，压缩包 2278MB < 3072MB；原镜像与原 Dockerfile 未动；未连真实 tsec |
| [reports/local-image-and-policy-review-results.md](reports/local-image-and-policy-review-results.md) | Local 独立镜像与调度策略复核报告（含 RUNBOOK 取舍分析） | local 独立镜像仅存本地 Docker 不压缩、零挂载自包含仿真通过；策略常量 3/20m/多flag×1.5/1次/90m 集中 policy.ts 并支持 env 覆盖，窗口按题预算判断防 Brief 时间虚标，only/exclude 对齐 mirrorStrike；117 单测全绿 |
| [reports/audit-07f2ee5-to-24b877a-and-tsec-readiness.md](reports/audit-07f2ee5-to-24b877a-and-tsec-readiness.md) | 07f2ee5..24b877a 过程/文档/代码审计、Zero-Prior 思想回顾与 tsec local 就绪方案 | 只读审计（未改运行代码/未连真实 tsec）：确认 117 单测与门禁全绿、边界与镜像产物干净；发现 F1 多行题面击穿 8 行 Brief、F2 start 重试/空地址、F3 模型 key `/proc` 残余、F4 非 root Java 环境等；给出 R0–R4 分阶段方案与 local 开跑检查清单，修复待批准 |
| [reports/r0-fixes-and-tsec-readiness-recheck.md](reports/r0-fixes-and-tsec-readiness-recheck.md) | R0 修复与本地 tsec 就绪复核报告 | 用户批准 R0 后修复 F1/F2/F4/F5/F6/F7/F11（F3 按指示复用现有 key、不单独隔离）；126/126 单测、typecheck/check/oracle gate 通过；重建 local 镜像（ID 082a4e57…，含 `/opt/tools/jdk8`，不压缩无 key）；local standalone 与 legacy local 仿真通过；真实 tsec 仍需 VPN/token/key 与 R1/R2 批准 |
| [reports/kb-retention-and-direction-update-results.md](reports/kb-retention-and-direction-update-results.md) | KB 保留与方向共识落地实现验证报告（2027-01-01） | KB 默认保留（local 宿主只读挂载、hosted 构建期烘入，排除 `playbook-tsec`；`--no-kb`/include/exclude 可切换）；Brief/manifest/run-config 如实记录 KB 事实；133/133 单测与 check 通过；local 镜像重建（ID f7b83ea9…）与带 KB 仿真通过；hosted 镜像按用户指示暂不构建；未连真实 tsec |
| [reports/nuclei-kb-and-window-prepare-readiness-results.md](reports/nuclei-kb-and-window-prepare-readiness-results.md) | 本地测试准备第一步实施与理念一致性复核报告 | 清理文档目标元规则冗余句；local 镜像新增 nuclei 默认模板 wrapper（默认 `/opt/kb/nuclei-templates` + `-duc`，显式参数透传）；窗口容纳新增 `prepareReserveMinutes`（默认 5m，可 env/CLI 覆盖）；local 镜像重建（ID 0a8fa239…）与两套 local 仿真通过；136/136 单测与 check 通过；既定理念文档一致性核对完成；hosted 未构建 |
| [reports/tsec-real-local-6task-run-results.md](reports/tsec-real-local-6task-run-results.md) | 真实 tsec local 六题测试结果报告（2027-01-01） | 用户指定切片 `bctf2026-04/12/17/21/27/35`、90 分钟、DeepSeek、KB 保留；R1 只读核对 37 题全部 `stopped`；R2 默认策略实跑 6 题：平台确认 3 题出 flag（04/12/17），3 题 20m 超时（21/27/35）；`leakedEnvCount=0`、`promptPurityViolations=0`、无残留；真实 tsec 题单无 attachments、离线附件由 `start` 容器提供；未改代码/策略、未构建 hosted、未 push |
| [reports/tsec-real-local-retry-30m-results.md](reports/tsec-real-local-retry-30m-results.md) | 真实 tsec local 重试运行结果报告（30m / 重试 1 次，2027-01-01） | 用户将默认策略改为 `perTaskMinutes=30`、`maxAttempts=2`（重试 1 次）；TDD 更新测试与文档、136 单测/check/local 仿真通过（提交 `5de7d45`）；已完成的 04/12/17 被跳过，重试 21/27/35：`21` 在 23m14s 解出，`27` 两次 30m 超时，`35` 第 1 次超时、第 2 次约 27m 自行结束未解出；共 5 次尝试、`gainedFlagsTotal=1`、`leakedEnvCount=0`、`promptPurityViolations=0`、无残留；未改其它策略、未构建 hosted、未 push |
| [reports/tsec-real-local-rerun-20270101-2309-results.md](reports/tsec-real-local-rerun-20270101-2309-results.md) | 真实 tsec local 重测报告（默认基线策略 + 项目配置文件 LLM，2027-01-02） | 用户提供新 token/VPN 后以默认策略（3 槽位 / 30m / maxAttempts 2 / 90m；KB 默认；B1/B2/B3 关）重跑 6 题：`04/12/17/21` 解出、`27/35` 两次尝试未解出；8 次尝试、`gainedFlagsTotal=4`、69.76M tokens、A2 修正自身容器 IP 误报后 `hardFailures=[]`；证实 `configs/project.yaml` 的 LLM 配置在真实 tsec local 生效；未改策略/题面/判据、未构建 hosted、未 push |
| [reports/tsec-round-evaluation-and-optimization-proposal.md](reports/tsec-round-evaluation-and-optimization-proposal.md) | 真实 tsec 两轮测试后的 Zero-Prior 设计/理念评估与下一步优化方案（2027-01-01，DeepSeek 评估） | 合并两轮 11 次尝试事实（4/6 平台确认、86.23M tokens、94.2% 花在未解出/失败尝试）；按七条不变量逐条对照证据；列出强项与未证明/张力（样本归因、成本尾部、重试收益不均、时间感知、多 flag×重试×窗口交互、失败题审查、可观测性/文档状态、F3 残余）；提出 P0 文档/审计脚本/多 flag 仿真、P1 KB 消融/预算上限/retry 记忆/时间可供性、P2 泛化/hosted/长期对抗；附 7 项待用户拍板清单；未改代码/策略 |
| [reports/tsec-round2-b1-b2-b3-results.md](reports/tsec-round2-b1-b2-b3-results.md) | 第二轮真实 tsec local B1/B2/B3 对照测试结果报告（模式 S，2027-01-02） | 单 token 预随机分半冻结（种子 `round2-20270102-4ca9f829`、三组 `assignmentSha256`）；六臂串行 32 次尝试、平台确认 25/30 题解出、160.17M tokens；B1 两臂各 5/6、B2 6/6 vs 5/6、B3 3/3 vs 1/3（attempt 2 池非空比例 1/2）；A2 修正远端 `/proc` 误报与 `message.toolCallId` 解析；B3 臂 B 保留 1 条真实 `outside_http_targets`（直连 example.com/1.1.1.1 被拦截，未成功出站）；未改策略/题面/判据、未构建 hosted、未 push |
| [reports/tsec-round2b-followup-results.md](reports/tsec-round2b-followup-results.md) | 第二轮 follow-up：09 首触、B3 扩大样本（部分）、P1 调度回放与 P2 回调探测（2027-01-02） | `09` 3/3 flags 28.9m 解出；B3 扩大样本仅臂 A attempt1（22/34/35 均未解，54.06M tokens），attempt2 因平台窗口中止、臂 B 未跑；P1 回放显示当前默认 30m/3 槽约 22/37、20m/5 槽约 30/37；P2 实测目标可回连宿主 tun0 `10.254.1.20`（十进制 IP 过 W04），不可达 Agent 容器；含边界事件与清理事实 |
| [reports/tsec-rounds-retrospective-and-next-round-plan.md](reports/tsec-rounds-retrospective-and-next-round-plan.md) | tsec 全部轮次复盘与下一轮（R3）测试方案（2027-01-02） | 全部 55 次尝试/381.85M tokens 汇总；37 题中 30 题曾解出、7 题未解归因（22 拓扑已实证、35 疑似、27/28/34/23/24 能力近失或能力墙）；KB/timeFacts/B3 事实；P1 调度回放与 P2 回调发现；R3 方案（KB 默认 off；2 新 token 对照 30m/3 槽 vs 20m/5 槽；回调中继待批）；待用户提供新 token/OVPN 与批准项 |
| [reports/tsec-round2-b1-b2-b3-preregistration.md](reports/tsec-round2-b1-b2-b3-preregistration.md) | 第二轮 tsec 测试 B1/B2/B3 实验预注册协议（能力就绪版，2027-01-01） | 能力开关说明（B1 `--no-kb`、B2 `--time-facts`、B3 `--retry-memory` 默认关）；单变量臂定义（B1/B2 `maxAttempts=1` 隔离重试、B3 `maxAttempts=2`）；tsec 账本不可重置导致的对照禁令与模式 S（单 token 预随机分半 `prepare-b-split.ts`）/模式 P（双隔离 token 同题配对）选择；操纵检验指标（含 B3 attempt2 池非空比例）与开跑前冻结清单；真实运行待用户提供 VPN/token/题池/预算 |
| [reports/tsec-round-closeout-independent-review.md](reports/tsec-round-closeout-independent-review.md) | 两轮真实 tsec 测试收尾：独立复核、理念评估与下一步优化方案（2027-01-01，`k3.2-flash`） | 交叉核对 11 次尝试原始产物确认 DeepSeek 数字属实；修正描述 Jaccard 重试推断、wall-clock vs token 成本、时钟可供性定性；代码复核新发现 C-1（波次门与实际派发不一致/F9 激活）、C-2（initialCorrectAtFirstStart 与增量层级）、C-3（status=completed 但 goalReached=false）、C-4（池预过滤）；提出轨道 A（文档收口/run 审计器/调度一致性小修）、轨道 B（KB 消融/时钟可供性/Earned Prior 对照）、轨道 C（泛化新题预注册/hosted 闭卷/AI-vs-AI 威胁模型）；未改代码/策略 |
| [reports/p2-m1-m2-p0-p1-remediation.md](reports/p2-m1-m2-p0-p1-remediation.md) | P0/P1 修复闭环报告 | 门卫三态与重投恢复、自然法则防 /proc 侧信道与超时零残留加固、派生产物脱敏、manifest/run-config v1.2、互斥锁、Report-as-Code；62 测试与 12 项 Oracle gate 全过；未跑 Agent 实验 |
| [reports/p2-m1-m2-audit-and-philosophy-review.md](reports/p2-m1-m2-audit-and-philosophy-review.md) | P2-M1～M2 独立审核与思想研究 | 异模型只读审查（代码/契约/日志机器对账）：A 类红线问题（判分器异常判错、KB 题解污染、flag 落盘日志、Spec Gate）、B 类契约/工程缺口、C 类构念效度；Zero-Prior 思想再探讨与分层修复方案（代码未改，待批准） |

### 3.4 参考背景（references/）

- [references/prior-art.md](references/prior-art.md)：mirrorStrike 重开缘起、superagent / muteki / DSH 取舍、历史概念映射；§11 本地材料列出全部本机绝对路径（含共享 KB、本地靶场、DSH 安装）。
- [references/local-test-env.md](references/local-test-env.md)：本地测试环境 pvlbench（四题平台）的端口、鉴权、账本与启停语义、附件哈希、API 速查、项目内接口/CLI 用法与安全纪律。
- [references/tsec-runbook.md](references/tsec-runbook.md)：tsec 最小系统轻量运行与应急手册（面向人类操作者，绝不进模型上下文）：开跑前检查、策略/env 速查、local/hosted 启动、运行观察、离线 run 审计（`scripts/audit-tsec-run.ts`）、异常清理与闭卷纪律。

### 3.5 历史归档（archive/）

- [archive/decision-log-d1-d20.md](archive/decision-log-d1-d20.md)：D1–D20 决策**原文完整存档**（含一次性 smoke 审批单等历史措辞）。
- [archive/review-v0.9-and-next-plan.md](archive/review-v0.9-and-next-plan.md)：v0.9 只读复核底稿；旧状态描述与旧路径保留历史原貌，不作现行依据。

## 4. 文档规范（新增/移动文档时遵守）

1. **唯一入口**：`docs/README.md`；其余文档必须归入 `spec/`、`records/`、`reports/`、`references/`、`archive/` 五类之一，禁止在 `docs/` 根目录新增散落文件。
2. **命名**：文件与目录使用小写 kebab-case；仅 `spec/` 使用两位数字前缀 `NN-name.md` 表达阅读顺序（现有 00–05，新规范顺延 06…）；其他类别不加数字前缀。`reports/` 按阶段命名（`phase0-stage*-results.md`），历史文件名保留原样。
3. **分层职责**：
   - `spec/`：现行规范（宪法 / 契约 / 路线 / 组织）；改动需版本化并说明影响；
   - `records/`：复盘、接触台账等非规范记录；可追加更新；
   - `reports/`：实证结果，只增不改；勘误写在文首并注明日期；
   - `references/`：背景、资料与本地绝对路径；不构成契约；
   - `archive/`：历史原文，不可修改；保留旧路径/旧字段原貌，不作为现行依据。
4. **链接**：仓库内文档互链一律用相对链接；引用宿主机本地资产用 `/opt/...` 绝对路径（并确保存在）；禁止死链。移动/改名文档后必须同步更新 `docs/README.md`、仓库 `README.md`、`AGENTS.md`、`references/prior-art.md` 中的本地路径，并重跑全库链接检查。
5. **内容边界**：禁止写入 token、模型 key、真实 flag/口令/答案明文、凭据；禁止放入 KB 副本与运行产物；确需附件时放 `docs/assets/` 并先在本文件登记。
6. **写作纪律**：规范类中文、先结论后细节；历史数字与作废轮次如实保留并标明口径，不粉饰、不使用未脱敏答案。

## 5. 旧路径迁移表（2026-12-31）

| 旧路径 | 新路径 |
|---|---|
| `docs/00-charter.md` | `docs/spec/00-charter.md` |
| `docs/01-operating-model.md` | `docs/spec/01-operating-model.md` |
| `docs/02-human-bridge.md` | `docs/spec/02-human-bridge.md` |
| `docs/03-roadmap.md` | `docs/spec/03-roadmap.md` |
| `docs/04-project-layout.md` | `docs/spec/04-project-layout.md` |
| `docs/phase1-retrospective-and-future.md` | `docs/records/phase1-retrospective-and-future.md` |
| `docs/exposure-log.md` | `docs/records/exposure-log.md` |
| `docs/zero-prior-design.md` | 已删除（旧单文件重定向占位；请直接使用 `docs/README.md`） |

> `docs/reports/*`、`docs/references/*`、`docs/archive/*` 路径未变。归档文档中出现的旧路径提及属于历史原文，不做改写。
