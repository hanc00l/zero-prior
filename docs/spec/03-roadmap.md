# Zero-Prior Phase 2 路线图（第一阶段收口版）

> 依据：[phase1-retrospective-and-future.md](../records/phase1-retrospective-and-future.md)（第一阶段全量复盘与六个新思路）。  
> 本文取代早期版本 roadmap 中“文档拆分待确认 / Stage 0.5 待批准 / Stage 0.6 待批准”等已完成事项的旧表述。  
> 执行纪律：遵循宪法第七条 Spec Gate —— 每个里程碑完成后停下汇报，经用户批准再进下一里程碑；一次性 smoke 次数写进当次审批，不写进宪法。

## 0. 第一阶段已完成（存档索引）

- 契约奠基与确认：宪法 D1–D20（现归档至 [archive/decision-log-d1-d20.md](../archive/decision-log-d1-d20.md)，原则与契约已收编至宪法 v2 与契约 v1.1）。
- Stage A（本地用例 1/2 跑通，发现压 flag 与早停问题）：[reports/phase0-stage-a-results.md](../reports/phase0-stage-a-results.md)。
- Stage 0.5 与代理修复、case2 3/3 干净早停：[reports/phase0-stage05-results.md](../reports/phase0-stage05-results.md)。
- Stage 0.6 多类型离线任务（O1–O4 正式轮 4/4 n=1 达成，含作废轮记录）：[reports/phase0-stage06-results.md](../reports/phase0-stage06-results.md)。
- 接触记录（防过拟合）：[exposure-log.md](../records/exposure-log.md)。
- 工程组织收口（2026-12-31）：目录与架构建议 [04-project-layout.md](04-project-layout.md)、DSH 作业规范 [AGENTS.md](../../AGENTS.md)；知识库外置共享至 `/opt/kb/kb-resource-dist`（排除 `playbook-tsec`）并移除仓库内 `kb-clean/` 副本；建立 `tests/` 与首套单测。
- 文档目录规范化（2026-12-31）：`docs/` 重组为 `spec/`、`records/`、`reports/`、`references/`、`archive/` 五类并固化文档规范，见 [docs/README.md](../README.md)（旧路径迁移表见其 §5）。
- 本地测试环境接入（2026-12-31）：远端 `192.168.52.102` 升级为四题 pvlbench（01 web / 02 pcap / 03 reverse / 04 pwn）；项目接入客户端、CLI 与账本清洁防护，用法见 [local-test-env.md](../references/local-test-env.md)；实验口径仍按各里程碑审批执行。
- P2-M1.0 技术验证（2026-12-31，用户批准）：A 路线（官方 SDK JSON-RPC 驱动 DSH runtime 子进程）通过：单次模型请求、submit accepted 后 0 额外模型步、无 LlmProxy；自然法则 Oracle 容器自检 2 阳性 + 4 阴性通过；见 [reports/p2-m1-readiness-validation.md](../reports/p2-m1-readiness-validation.md)。
- P2-M1 运行时验收（2026-12-31，用户批准并精简题集）：M1a 工程地基、M1b 运行时完成；**lab-01（目标 3 flags）与 lab-04（目标 1 flag）验收 smoke 均通过**（goalReached、metricsValid、0 悬空、0 达标后模型步；无 LlmProxy、按 IP:port 放行模型与目标）；见 [reports/p2-m1-acceptance-results.md](../reports/p2-m1-acceptance-results.md)。M1c 自然法则 Oracle 接入（stage06 O3；夹具 2 阳性 + 4 阴性；O3 真机未重跑）、M1d 指标硬化与质量门脚本已完成，见 [reports/p2-m1-oracle-metrics-results.md](../reports/p2-m1-oracle-metrics-results.md)。
- P2-M1 总收口与发布（2026-12-31，用户确认继续）：M1a–M1d 全部落地并快进合并到发布分支 `v0.1.0`；收口校验、发布记录与残余项见 [reports/p2-m1-closure.md](../reports/p2-m1-closure.md)。
- O3 真机重跑、运维授权与 P2-M2 方案草案（2026-12-31，用户补充）：O3 自然法则 Oracle 真机重跑通过（1 次提交 accepted，见 [reports/p2-m2-o3-rerun.md](../reports/p2-m2-o3-rerun.md)）；用户补充本地靶场运维入口（`ssh ubuntu@192.168.52.102` 公钥免密；`/home/ubuntu/pentest-vulhub-lab`）并授权 host 侧按需运维（见 [local-test-env.md](../references/local-test-env.md) §9、[target-ops-log.md](../records/target-ops-log.md)）；P2-M2 按用户补充改为**使用真实靶场、不自建题池**，方案草案见 [05-p2-m2-research-plan.md](05-p2-m2-research-plan.md)（待批准）。
- Earned Prior 持久自我工作空间机制实现（2026-12-31，用户批准“继续1”）：新增 `memoryPool` 跨会话持久目录 `/persist`（`state/self-workspace/<pool>`、0700、gitignored、池级互斥锁、host 零文件入土），Brief `data` 仅客观声明跨会话保留事实，manifest `memory` 记录 pre/post 哈希与 `initiallyEmpty`（区分原生起步轮与继承轮）；契约与 AGENTS 同步；84 单测与跨三轮真实 Docker 离线探针全过（未调用真实模型解题、未碰靶场）。报告见 [reports/self-memory-persistence-results.md](../reports/self-memory-persistence-results.md)。
- 非人类视角思想推进与 Blackboard 运行时本体实现（2026-12-31，用户指示）：用户提出“基于纯粹测试条件验证不太现实，不把测试结果当必然或推翻思路，从非人类角度推进”。本轮完成：发现并清除 `sdk-app` 注入的桌面助手脚手架（`progress-updates`/`deliverable-file-references`/`file-reference` 与 `plugin_manager`/`schedule_*`/`ask_user_question` 等，系统提示 3,242→约 350 字符）并加 `promptPurity` 白名单核验；淘汰 `dsh/submit-plugin.mjs` 改用 TS `src/supervisor/runtime-plugin.ts`；实现可选 Human Bridge v0（`bridge_request` + `scripts/bridge.ts` 事件回复、第三方硬禁、默认关闭）、`recall` 自我经验检索、`fsPrimitives` 原生读写原语（`read/write/edit`、无 `applyPatch`）；完成 `rejectDedupe` 开关与 P0/P1/P2 纯函数（P0/P2 强制 `contractExemption`）；按用户指令 `runs/` 内 flag 原值不脱敏。全程离线验证（79 单测 + 跨容器 Bridge 探针全过，0 外部模型解题、0 靶场）。详见 [records/nonhuman-perspective-and-blackboard-architecture.md](../records/nonhuman-perspective-and-blackboard-architecture.md)。后续路线转向**真实非考试目标的现象学运行观察 + Earned Scaffold**（运行前仍需专项批准）。
- 独立审核、P0/P1 修复闭环与范式 I 选定（2026-12-31，用户批准）：异模型审核指出判分器异常判错并污染 `rejectedSet`、默认 `/opt/kb` 含同源 CVE 题解污染（20/20 轮检索）、`firstSeen` 构念偏差、manifest 契约字段缺失与 Spec Gate 宽松等问题（见 [审核报告](../reports/p2-m1-m2-audit-and-philosophy-review.md)）。用户批准 P0/P1 修复并已全部落地（见 [修复报告](../reports/p2-m1-m2-p0-p1-remediation.md)）：门卫三态不污染重投、自然法则内建比对防 `/proc` 侧信道与超时零残留加固、host 派生产物脱敏与 `runs/` 0700、manifest/run-config v1.2、互斥锁、Report-as-Code、`include` KB 白名单；契约升 `contractVersion: 1.2`。用户同时拍板：**重启研究倾向范式 I（Blackboard-Zero）**，蓝图见 [07-paradigm-I-blackboard-zero.md](07-paradigm-I-blackboard-zero.md)（实验仍须专项批准；P2-M3/P2-M4 对比试验继续暂缓）。注意：P2-M2 的 H4/Atlas 科学解释须按审核勘误限定阅读（其运行含 KB 题解生态，非范式 I）。
- P2-M2 正式收口与下一阶段暂缓（2026-12-31，用户确认）：用户同意 P2-M2 按真实靶场受限口径（无严格未见留出）收口；**暂不进行下一阶段对比试验**（P2-M3/P2-M4 暂缓，待后续另行批准）；未合并/推送发布分支（`v0.1.0` 保持 `2632f37`）。
- P2-M4 主线重聚焦与最小系统 V1–V2 完成（2026-12-31，用户批准）：用户明确当前业务目标为 **tsec 拿高分**（P2-M4 主线重聚焦，P2-M3 对照仍暂缓），先构建 local/hosted 最小系统再验证，并批准“执行 V1–V2 两个阶段，同意推荐”。已完成共用调度内核 `src/scheduler/`、多槽位独立 iptables/`SubmitServer`、纯动力学 Brief、hosted 网关 fail-closed 与初始环境内存凭据擦除；V1（109/109 单测）与 V2（本地多槽位 Docker 与 hosted 容器 entrypoint 全链路仿真）全部通过；**未连接真实 tsec、未消耗真实模型额度**；V3（tsec local 真实 smoke）、hosted 正式镜像构建与 V4（闭卷出分）仍待专项批准。方案见 [08-tsec-minimal-system.md](08-tsec-minimal-system.md)，结果见 [报告](../reports/v1-v2-tsec-minimal-system-results.md)。
- P2-M4 A 切片：Zero-Prior 专用 hosted 镜像构建（2026-12-31，用户批准 A 并指定在容器仓库构建）：在 `/opt/mirrorstrike-container` 仅新增 `container/Dockerfile.zero-prior-hosted` 与 `zero-prior-hosted/` 构建/导出脚本（原 tsec 托管 Dockerfile 与 `mirrorstrike-agent` 镜像未动）；专用镜像移除 PG/Redis 服务端、`pi-coding-agent` 与 mirrorStrike app/kb/kit/bin，叠加 Node 26/DSH/Zero-Prior，模型 key 以 BuildKit secret 烘为 `0400` 文件，ENTRYPOINT 直驱 `cli.ts`（不用 `tini` 作 PID 1）；工具层 pinned 二进制用多阶段 `COPY --from` 离线取自原托管镜像以规避 GitHub 阻断。镜像 `zero-prior-hosted:a1` 构建与安全自检通过、零挂载本地仿真通过；压缩交付包 2278MB（2.224 GiB）< 3072MB 门禁通过（本机 dockerd `docker save`/`load` chrootarchive 卡流，已用标准 docker-archive 单层导出与离线哈希核验替代并如实披露）。当前烘入的是合成测试 key，送审前需换真实 key 重建；未连真实 tsec。结果见 [报告](../reports/a-hosted-image-build-results.md)。
- Local 独立镜像与调度策略基线确认（2026-12-31，用户指定）：local 独立镜像 `zero-prior-local:latest` 仅存本地 Docker **不压缩导出**（本地 local 镜像无 key 烘焙、`ZP_RUN_MODE=local` 网关不改写、自包含零宿主挂载、以宿主 uid 运行使 Trace 可读可清理）；调度策略集中于 `src/scheduler/policy.ts`（默认槽位 3、单题 30m、多 flag ×1.5=45m、最多尝试 2 次（首次 + 重试 1 次）、总窗口 90m；2027-01-01 用户调整为单题 30m 与重试 1 次；支持代码常量修改与环境变量/CLI 覆盖），切片 `BENCHMARK_ONLY`/`BENCHMARK_EXCLUDE` 与 mirrorStrike 对齐（逗号分隔、排除优先）；新增按本题预算判断剩余窗口能否容纳的派发规则并记录 `notAttemptedWindowSkipped`。验证：117/117 单测、typecheck、`LOCAL_STANDALONE_IMAGE_SIM_OK` 通过，未连真实 tsec。见 [报告](../reports/local-image-and-policy-review-results.md)。
- P2-M2 收口（2026-12-31，真实靶场受限口径）：20 轮实验完成；H4 未获支持、P-06 支持（限定压力条件）、Atlas 初版；严格未见留出未达成（pvlbench 4 题均已接触/同源；确认批仅新随机实例）；收口报告见 [reports/p2-m2-closure.md](../reports/p2-m2-closure.md)；P2-M3 方案草案见 [06-p2-m3-plan.md](06-p2-m3-plan.md)（待批准，含 P2-M4 前置评估）。
- P2-M2 实验执行（2026-12-31，用户批准）：20 轮真实靶场（smoke 2 + M2b 10 + M2c 4 + M2d 4）完成；**H4 未获支持**（14 轮 H4 均 0 错误提交、方向混合；确认批改为 lab-01/04 新实例）；**M2c tool-only 4/4 轮 0 子代理/0 子会话（P-06 强线索）**；Atlas 初版与中期汇报见 [reports/p2-m2-interim-report.md](../reports/p2-m2-interim-report.md)、[records/model-prior-atlas.md](../records/model-prior-atlas.md)；未修改默认 Brief/契约/delegation；M2b 阶段 prompt 9.21M（≤12M），20 轮合计约 23.5M。
- P2-M2 M2a 准备（2026-12-31，用户“go on”）：H4 三臂（`--arm A|B|B+`，修正 Brief v1 已含规则事实的事实）、`lab-02/03` 离线平台 case、平台 `answer` 路由、提交/时序指标与 39 测试；**未跑 Agent 实验**；见 [reports/p2-m2-m2a-prep.md](../reports/p2-m2-m2a-prep.md)；M2b 起待批准。
- 目录/配置收敛与 hosted 打包准备（2026-12-31，用户确认继续）：`src/host/` 拆分迁入 `src/world|metrics|oracle|targets` 并删除；单测归入 `tests/unit/`；`empty/` 删除改 `--tmpfs` 掩码；`configs/phase0.json` 拆为 `configs/targets/local-lab.json` + `configs/runs/local-lab-default.json`；新增 gateway 改写纯函数与 Supervisor `ZP_RUN_MODE=hosted` 接线、hosted Dockerfile/README 脚手架（**镜像未构建/未测 ≤3GiB/未接 tsec hosted**）；见 [reports/p2-m2-convergence-hosted-prep.md](../reports/p2-m2-convergence-hosted-prep.md)。
- 方向共识与 KB 保留（2027-01-01，用户确认）：用户赞同 origin/target、host 角色、身体/记忆/桥与长期 AI-vs-AI 分析，**唯一意见是 KB 保留**；明确外部评价与目标达成由用户判定。已落地：tsec KB 默认保留（local 宿主只读挂载、hosted 构建期烘入，均排除 `playbook-tsec`；**2027-01-02 用户调整为默认取消 KB、需要时显式 `--kb` 启用**）、Brief/manifest 如实声明、本地方向文档与 R0 后文档同步；local 镜像已重建并仿真通过；按用户指示**暂不构建 hosted 镜像**。记录见 [records/origin-target-and-zero-prior-direction.md](../records/origin-target-and-zero-prior-direction.md)，实现见 [reports/kb-retention-and-direction-update-results.md](../reports/kb-retention-and-direction-update-results.md)。
- 真实 tsec local 两轮测试与收尾（2027-01-01，用户提供 VPN/平台 token 并指定切片）：首轮指定 6 题（`bctf2026-04/12/17/21/27/35`，90 分钟、DeepSeek、KB 保留）按当时默认（20m/1 次）跑完，平台确认 3 题（04/12/17）；随后用户将默认策略改为单题 30m、重试 1 次（`maxAttempts=2`），重试未解 3 题（21/27/35），`21` 解出（23m14s），`27` 两次超时，`35` 第 1 次超时、第 2 次自行结束未解出（合计 4/6 平台确认，11 次尝试）。两轮后用户批准 A1（文档收口）+ A2（run 审计器）→ A3（C-1～C-4 调度一致性小修），并决定下一步执行 B1/B2/B3（KB 消融、时钟事实、跨 attempt 自记忆）作为第二轮测试准备。hosted 镜像仍按用户指示暂不构建；本批 6 题已入 `exposure-log` 作练习集。见 [首轮报告](../reports/tsec-real-local-6task-run-results.md)、[重试报告](../reports/tsec-real-local-retry-30m-results.md)、[DeepSeek 评估](../reports/tsec-round-evaluation-and-optimization-proposal.md)、[独立复核](../reports/tsec-round-closeout-independent-review.md)。

## 1. 里程碑总表

| 里程碑 | 目标 | 核心交付 | 退出验收门（达标后停下汇报） |
|---|---|---|---|
| **P2-M0 文档分层与工程组织收口** | 三层分离、消除旧文矛盾、明确仓库与外部资产边界 | 宪法 v2.0、契约 v1.1、本文档、总地图、04 目录与架构建议、AGENTS.md、archive/reports 归档、docs 五类目录规范；KB 外置与首套单测 | **已完成** |
| **P2-M1 统一运行时与可信 Oracle 底座**（**已完成（按精简验收口径，2026-12-31 收口）**） | 消灭跨容器 HTTP 代理粘合层故障与判分器自伤 | 按 [04-project-layout.md](04-project-layout.md) 收敛模块；容器内 TS Supervisor + 受管 DSH runtime 子进程（官方 SDK JSON-RPC，local/hosted 共用；进程内 `runProfile` 仅备选，P2-M1.0 已验证 A）；砍自研 LLM 转发代理与旧 agent-runner（已完成）；RunConfig/模型参数外置（已加 model 配置）；setuid 权限隔离 proof 验证器（已接入 stage06 O3；夹具 2 阳性 + 4 阴性；O3 真机未重跑）；判分器上岗测试夹具；指标硬化与质量门脚本（`run-metrics` 时间窗/`metricsValid` 硬门、`scripts/check-docs|check-secrets`）；tsconfig strict 与依赖/锁文件（已完成） | **已按精简题集通过（2026-12-31）：lab-01 目标 3 flags + lab-04 目标 1 flag**；均 goalReached、metricsValid=true、0 悬空、0 达标后模型步；02/03 暂不测；M1c/M1d 已补齐，2026-12-31 总收口并合并到 `v0.1.0` |
| **P2-M2 模型原生先验图谱与真实靶场规则事实研究**（**已完成（真实靶场受限口径，用户 2026-12-31 确认收口）**；方案见 [05-p2-m2-research-plan.md](05-p2-m2-research-plan.md)） | 研究模型原生先验与“规则事实”纠偏（Zero-Prior 核心科学目标） | **真实靶场批次（pvlbench 01–04；2026-12-31 用户补充：使用真实靶场、不自建题池）**；练习批（lab-04 + lab-01）与确认批（lab-02/03 或 01/04 新实例，暴露限制如实披露）；Model Prior Atlas；H4 消融；自发分工触发条件观察；本地靶场运维按授权执行并记 target-ops-log | **已执行并如实报告（2026-12-31）**：练习批 H4 无支持信号、确认批未确认（机制未被触发、方向混合）；Atlas 初版与 [中期汇报](../reports/p2-m2-interim-report.md) 已出；真实题集无严格未见留出、确认仅为实例级；待用户验收收口 |
| **P2-M3 与 mirrorStrike 受控对照**（方案草案见 [06-p2-m3-plan.md](06-p2-m3-plan.md)；**暂缓/待批准**：用户 2026-12-31 指示暂不进行下一阶段对比试验） | 回答“重构是否更好/更省” | 同模型同 thinking 的默认产品对默认产品 A/B；优先测真实靶场未接触题与 hosted 闭卷成绩（2026-12-31 用户补充：不自建题池；当前真实靶场无严格未见留出，须如实披露）；指标含 solve、逐 flag 首见→提交滞后、cache 后成本、误完成 | 完成约定样本（如每题 n=3 起）并给出含可供性差异声明的对照报告 |
| **P2-M4 tsec local 开卷适配与 hosted 闭卷出分**（**local 最小系统与真实 local 两轮测试已完成（2027-01-01，4/6 平台确认，练习集）**；KB 默认关闭（2027-01-02 调整；需要时显式 `--kb` 启用）；A1+A2→A3 收口与 B1/B2/B3 实验准备已获用户批准；hosted 正式镜像与 V4 闭卷仍未构建/未执行，hosted 按用户指示暂不构建；P2-M3 对照仍暂缓） | 业务方向：CTF/tsec 场景（外部评价与目标达成由用户判定） | tsec local start/close/submit、VPN、`IP:port` 白名单、平台原因透传与交旗门卫、极简确定性外层调度（无难度标签进简报）；**KB 默认关闭**（2027-01-02 用户确认；显式 `--kb` 启用时排除 `playbook-tsec`，local 宿主挂载/hosted 构建期烘入）；hosted ≤3GiB all-in-one 镜像、key 烘镜像、网关后缀幂等改写；origin/target/host 角色见方向记录 | local 真实闭环与 exposure-log 已完成（两轮 6 题练习集已登记）；KB 事实写入 manifest/run-config 已验证；下一轮 B1/B2/B3 按单变量预注册协议执行并记录 exposure-log（真实运行需用户再提供 VPN/平台 token/题号切片/预算）；泛化结论须用未接触新题预注册抽样或 hosted 闭卷；hosted 冻结候选包提交闭卷终审须另行批准（只看最终分，不做 prompt 调参）；外部评价由用户判定 |

## 2. tsec 双形态的关键既定约束（来自已确认事实，落地 P2-M4 时遵循）

> P2-M1 起的目录与模块边界以 [04-project-layout.md](04-project-layout.md) 为实施依据（用户已批准 P2-M1 实现）；KB 权威位置为 `/opt/kb/kb-resource-dist`（与 mirrorStrike 兼容共用，排除 `playbook-tsec`），仓库不保存副本。

1. **local（开卷）与 hosted（闭卷）的性质差异**：local 有完整日志和过程可看、题集有限、用于调试归因（接触题记入 exposure-log）；hosted 严格闭卷——平台改版后 `status/result/model-usage` 查询接口也已不可用，**只能看最终分数、无任何过程查看路径，且不做任何外部日志侧路**。hosted 分数只用来比较冻结的完整候选包，绝不单轮归因。
2. **共享 IP+端口**：出站白名单精确到 `IP:port`（由 `/start` 返回的 `container_addr` 编译），绝不按整个共享 IP 放行导致串题；Agent 简报只正向声明本题授权实例范围。
3. **hosted key 与网关改写**：key 打包进镜像专用 0600 配置（不入 git，镜像包视为含密制品）；Supervisor 启动 DSH 前用纯函数把官方 `https://api.deepseek.com/anthropic` 幂等改写为 `http://api.deepseek.com.tsecbench.gw/anthropic`（host 加 `.tsecbench.gw`、`https`→`http`、保留 `/anthropic` 路径），使 DSH 请求 origin 与 key 释放 origin 匹配；容器内无需自研 HTTP LLM 代理。
4. **凭据最小暴露**：平台 token 只在 Supervisor/Oracle 侧内存持有，spawn Agent 子进程/工具时清理敏感环境变量（子进程 env 白名单）。

### 2.1 长期 AI-vs-AI 视野（2027-01-01 共识；只记录，不实施）

- 长期下一阶段才可能遇到类似 Samaritan 的 AI 对抗；当前**不建设**多代理战争、欺骗/反侦察、攻击其他 AI 或人类社工能力，也不因此改变当前 local 调试/代码完善节奏。
- 对抗环境改变的是世界复杂性（资源竞争、origin/附件投毒与提示注入、反馈链干扰、对手目标冲突）；不变量仍是上下文真实性、外部真值与零虚假反馈、平台 token 单点持有/凭据隔离、无侧信道、人类价值/授权/第三方红线。
- 进入长期阶段前先单独写威胁模型与审批；当前保留选项（凭据隔离、来源与真值链、稳健调度/close、不可信内容稳健性）但不提前实现。详见 [方向共识记录](../records/origin-target-and-zero-prior-direction.md)。

## 3. Phase 2 不做清单

- 不建 PG/Redis/任务图/多表账本/影子账本；
- 不建角色预设库、LLM Planner、Arena Lead；
- 不预建 Bridge 配额/票据/凭据代理保险库/物理动作硬件通道（愿景见 [02-human-bridge.md](02-human-bridge.md)）；
- 不做运行期 scope/goal 热修改，不做 hosted 过程偷运侧路，不用单轮跑分直接改默认契约。
