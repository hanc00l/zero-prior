# Zero-Prior 项目目录与架构组织（建议稿）

> 日期：2026-12-31（第一阶段收口后）  
> 性质：工程组织建议稿；经批准后作为 P2-M1 的收敛依据。配套文档：[00-charter.md](00-charter.md)、[01-operating-model.md](01-operating-model.md)、[03-roadmap.md](03-roadmap.md)、[phase1-retrospective-and-future.md](../records/phase1-retrospective-and-future.md)、[AGENTS.md](../../AGENTS.md)。  
> 边界：本轮只做低风险整理（知识库外置、清理冗余目录、补测试与规范）；**不搬迁 `src/` 业务模块、不删除旧代理/旧 runner**，这些属于 P2-M1，须另行批准。

---

## 0. 一页结论

| 维度 | 推荐 |
|---|---|
| 仓库边界 | 仓库只放代码、文档、测试、配置模板、DSH 资产；**知识库、题目素材、凭据、运行产物、靶场环境均不入库** |
| 知识库 | 权威位置 `/opt/kb/kb-resource-dist`（与 mirrorStrike 兼容共用）；Zero-Prior 内置默认排除 `playbook-tsec`（配置可追加排除项）；容器内只读挂载到中性路径 `/opt/kb`。当前 CTF/tsec 运行**默认取消 KB**（用户 2027-01-02 确认；默认不挂载，显式 `--kb`/`ZP_KB_ENABLED=1` 启用时 local 宿主挂载、hosted 构建期烘入），`--no-kb`/白名单仍可显式切换并先验分账 |
| 运行架构 | 容器内**单一 TypeScript Supervisor** + **受管 DSH runtime 子进程**（官方 `@deepseek-ai/dsh-sdk-client` stdio JSON-RPC；P2-M1.0 已验证 A 路线）+ 容器外**薄 Truth Oracle**；local 与 hosted 共用同一套 Supervisor 代码；进程内 `runProfile` 仅备选 |
| 模型连接 | DSH 原生适配器直连模型端点；local 注入限额测试 key 并放行模型端点 `IP:port`，hosted 用纯函数改写网关 URL；**不再自研 LLM 转发代理** |
| 模块切分 | `src/contract`（薄契约纯函数）/ `supervisor` / `world` / `oracle` / `targets` / `metrics` / `cli` |
| 质量门 | TypeScript strict + TDD；判分器 ≥2 阳性 + ≥3 阴性夹具；文档链接检查；密钥/GT 零落盘；`metricsValid` 非空硬门 |
| 当前阶段 | 第一阶段收口、Spec Gate；未获明确批准不改运行代码、不启动实验 |

---

## 1. 现状审计（2026-12-31）

### 1.1 当前目录

```text
/opt/zero-prior
├── AGENTS.md                 # 本仓库 DSH 作业规范（≤200 行）
├── README.md                 # 仓库入口（面向人）
├── package.json              # npm 脚本（test/typecheck/check/oracle:gate）
├── tsconfig.json             # TypeScript strict 配置
├── .gitignore                # 忽略 runs/、凭据、运行期临时目录
├── configs/
│   ├── targets/local-lab.json      # 目标/KB/网络/cases（世界配置；不含凭据）
│   └── runs/local-lab-default.json # 默认 RunConfig（模型/delegation）
├── docs/                     # 分层文档：spec/、records/、reports/、references/、archive/（唯一入口 README.md）
├── dsh/                      # DSH patch 与 submit 插件（运行时资产）
├── docker/hosted/            # hosted 打包脚手架（Dockerfile 草案 + README；镜像未构建）
├── scripts/                  # check-docs.ts、check-secrets.ts（质量门）
├── src/
│   ├── cli/                  # phase0.ts（pvlbench CLI）、stage06.ts（离线任务 O1–O4）
│   ├── contract/             # types.ts、cases.ts、run-config.ts、dynamics-brief.ts、persistence.ts、purity.ts、redact.ts、gateway-url.ts
│   ├── metrics/              # derive.ts（指标派生）、summarize.ts（Report-as-Code 汇总对账）
│   ├── oracle/               # natural-law.ts（防侧信道自然法则 proof）、submit-gateway.ts（门卫三态）
│   ├── supervisor/           # entry.ts（容器内 SDK Supervisor，驱动受管 DSH runtime）
│   ├── targets/              # local-lab*.ts、local-lab-round.ts
│   └── world/                # container.ts、firewall.ts（网络/iptables）、self-memory.ts（持久土壤）、run-artifacts.ts、run-lock.ts、kb-mounts.ts、config.ts
├── tests/                    # unit/ 单测 + integration/ 探针 + oracle/ 上岗夹具
└── runs/                     # 每轮运行产物（gitignored）
```

外部固定资产（不属于本仓库）：

| 路径 | 用途 | 归属 |
|---|---|---|
| `/opt/kb/kb-resource-dist` | 共享离线知识库分发目录（含 `playbook-tsec`） | 与 mirrorStrike 兼容共用；Zero-Prior 只读且排除 `playbook-tsec` |
| `/opt/kb/kb-resource`、`/opt/kb/kb-index` | mirrorStrike 运行时知识资源与 Bleve 索引 | mirrorStrike |
| `/opt/mirrorstrike/test-attach` | 第一阶段 O1–O4 输入文件、PWN 目标二进制、靶场说明 | host-only；与平台附件字节一致；2026-12-31 用户确认 P2-M2 使用真实靶场、不自建 `tasks/`；本地副本仅作既有离线任务/备用 |
| `192.168.52.102:8888 / :8080 / :10004 / :10005` | pvlbench 本地测试环境：平台 API+附件 / lab-01 / lab-04 pwn / lab-04 信息页 | host-only；Agent 只能访问当前题授权入口；见 [local-test-env.md](../references/local-test-env.md) |
| `ssh ubuntu@192.168.52.102:/home/ubuntu/pentest-vulhub-lab` | 远端靶场仓库、权威接口手册与平台实现 | 运维入口：host 侧可在用户授权下按需启停/重置账本/换 flag（见 [local-test-env.md](../references/local-test-env.md) §9、[target-ops-log.md](../records/target-ops-log.md)）；不改题目/平台源码；解题 Agent 容器仍隔离 |
| `/opt/dsh`（软链） | 本机 DSH `0.4.1-alpha.1` 安装目录 | 外部运行时 |
| `~/.dsh/.credentials.yaml` | 模型凭据（`refs` 字段） | 宿主机私有，绝不入库 |

### 1.2 已识别问题与处置

| # | 问题 | 处置 |
|---|---|---|
| 1 | 项目内 `kb-clean/` 是 `/opt/kb/kb-resource-dist` 去掉 `playbook-tsec` 的副本（17,795 文件），与“共享知识库外置”原则冲突 | **已移除**；改为从权威源按白名单逐目录只读挂载（函数内置默认排除 `playbook-tsec`） |
| 2 | 根 `dsh-home/` 为早期冒烟残留，当前 runner 每轮在 `runs/<runId>/dsh-home` 新建 | **已移除**，并加入 `.gitignore` |
| 3 | `src/host/` 混合了编排、传输代理、判分器、指标、目标生命周期；`cli` 混入任务定义与判分逻辑 | P2-M1 按 §3 拆分；2026-12-31 目录收敛：`src/host/` 已拆入 `world/`、`metrics/`、`oracle/`、`targets/` 并删除；`cli` 拆分与配置外置继续推进 |
| 4 | `llm-proxy.ts` 与 `agent-runner.ts` 是自找的粘合层/死代码（5s 超时等故障源） | P2-M1 删除；模型走 DSH 原生直连 |
| 5 | 模型名、delegation、预算、镜像名硬编码在 runner 常量里 | **部分完成**：配置拆分为 `configs/targets/local-lab.json` + `configs/runs/local-lab-default.json`（模型/delegation 外置）；镜像名/预算仍为 runner/CLI 参数，待后续 |
| 6 | 无 `tests/`、无 `tsconfig.json`、无 git 仓库 | 本轮补 `tests/` 与 `npm test`；tsconfig strict 与 git init 列入 P2-M1 |
| 7 | 题目附件依赖 `/opt/mirrorstrike/test-attach`，跨项目耦合 | 远端 pvlbench 已提供 `/attachments/*` 统一下载（2026-12-31 接入客户端/CLI）；本地副本保留作离线备用；2026-12-31 用户确认 P2-M2 改用真实靶场、不自建 `tasks/` |
| 8 | `empty/` 挂载掩码是旧拓扑权宜 | **已消除**（2026-12-31）：`empty/` 目录删除，runner 改用 `--tmpfs /opt/mirrorstrike:ro` 只读掩码隐藏基础镜像自带旧资产 |

### 1.3 本轮已执行的整理

- 移除 `kb-clean/` 与根 `dsh-home/`；更新 `.gitignore`。
- 新增 `src/host/kb-mounts.ts` 纯函数与 `tests/kb-mounts.test.ts`；runner 改为读取 `config.knowledge.path` 与 `exclude`（函数内置默认排除 `playbook-tsec`），按白名单逐项挂载（先测试、后实现，3 例通过）。
- 新增 `tests/` 与 `npm test` 脚本（`node --test tests/`）。
- 现有源码注释与自研 submit 工具描述统一为中文；D16 的英文 `personaPrefix` 作为已确认契约保持原样。
- 新增 `AGENTS.md` 与本文档；其余目录暂不搬动。
- 文档目录规范化（2026-12-31）：`docs/` 重组为 `spec/`、`records/`、`reports/`、`references/`、`archive/` 五类，删除 `zero-prior-design.md` 重定向占位；全库链接与 `prior-art.md` 本地路径已同步，规范见 [docs/README.md](../README.md)。
- 本地测试环境接入（2026-12-31）：远端 pvlbench 升级为四题（01–04）；`src/targets/local-lab.ts` 对齐题单/附件/启停/提交/健康检查与账本清洁检查，CLI 新增 `health/challenges/attachments/attachment/start/close/submit --challenge`；用法与安全纪律见 [references/local-test-env.md](../references/local-test-env.md)。
- P2-M1.0 技术验证（2026-12-31）：A 路线 SDK JSON-RPC 运行时探针通过（1 次模型请求、0 额外模型步、无 LlmProxy）；自然法则 Oracle 容器夹具 2 阳性 + 4 阴性通过；见 [reports/p2-m1-readiness-validation.md](../reports/p2-m1-readiness-validation.md)。
- 真实靶场运维与 O3 重跑（2026-12-31，用户补充）：用户提供运维入口（`ssh ubuntu@192.168.52.102` 公钥免密；`/home/ubuntu/pentest-vulhub-lab`）并授权 host 侧按需运维（见 [local-test-env.md](../references/local-test-env.md) §9、[target-ops-log.md](../records/target-ops-log.md)）；O3 真机重跑通过（见 [reports/p2-m2-o3-rerun.md](../reports/p2-m2-o3-rerun.md)）；P2-M2 方案草案（真实靶场版、不自建题池，待批准）见 [05-p2-m2-research-plan.md](05-p2-m2-research-plan.md)。
- 审核后 P0/P1 工程与契约收敛（2026-12-31，用户批准）：`contract` 类型独立（`contract/types.ts`）消除对 `targets` 反向依赖并加静态测试；runner 改挂整 `src` 到 `/opt/zero-prior/src`（消除跨挂载目录相对 import 耦合）；新增 `run-lock.ts` 互斥锁、`run-artifacts.ts` manifest 纯函数、`contract/redact.ts` 与 `metrics/summarize.ts` 对账；自然法则 oracle 改为内建变量比对防 `/proc` 窃取、区分三态并零残留；契约升 v1.2。见 [修复报告](../reports/p2-m1-m2-p0-p1-remediation.md)。
- P2-M2 收口（2026-12-31）：按真实靶场受限口径收口（严格未见留出未达成）；H4 未获支持、P-06 强线索、Atlas 初版；收口报告 [reports/p2-m2-closure.md](../reports/p2-m2-closure.md)；用户确认收口并指示暂不进行下一阶段对比试验，[06-p2-m3-plan.md](06-p2-m3-plan.md) 暂缓/待批准。
- P2-M2 实验执行（2026-12-31）：20 轮真实靶场（smoke 2 + M2b 10 + M2c 4 + M2d 4）完成；H4 未获支持、M2c 4/4 轮 0 子代理（P-06 强线索）；Atlas 初版与中期汇报见 [reports/p2-m2-interim-report.md](../reports/p2-m2-interim-report.md)、[records/model-prior-atlas.md](../records/model-prior-atlas.md)；M2b prompt 9.21M（≤12M），20 轮合计约 23.5M；默认 Brief/契约/delegation 未改。
- P2-M2 M2a 准备（2026-12-31，用户“go on”）：**H4 三臂**（`--arm A|B|B+`；修正现行 Brief v1 已含规则事实的事实）、`lab-02/03` 离线平台 case（附件下载/账本/close/answer 路由）、提交/时序指标扩展；39 测试通过；**未跑 Agent 实验**；见 [reports/p2-m2-m2a-prep.md](../reports/p2-m2-m2a-prep.md)。
- 目录/配置收敛与 hosted 打包准备（2026-12-31，用户确认继续）：`src/host/` 拆分迁入 `src/world|metrics|oracle|targets` 并删除、单测归入 `tests/unit/`、`empty/` 删除改 `--tmpfs` 掩码；配置拆为 `configs/targets/local-lab.json` + `configs/runs/local-lab-default.json`（`src/world/config.ts` + `src/contract/run-config.ts`）；新增 gateway 改写纯函数、Supervisor `ZP_RUN_MODE=hosted` 接线与 `docker/hosted/` 脚手架（镜像未构建，待 P2-M4）；见 [reports/p2-m2-convergence-hosted-prep.md](../reports/p2-m2-convergence-hosted-prep.md)。
- P2-M1 实施进度（2026-12-31）：**M1a**（`@deepseek-ai/dsh-sdk-client`、`typescript`/`@types/node`、`tsconfig.json` strict、`typecheck`、lockfile）与 **M1b**（`src/supervisor/entry.ts`、`src/contract/cases.ts`；删除 `src/host/llm-proxy.ts` 与 `agent-runner.ts`；容器内 SDK Supervisor + 模型端点 `IP:port` 白名单）完成；**lab-01（3 flags）+ lab-04（1 flag）验收通过**（见 [reports/p2-m1-acceptance-results.md](../reports/p2-m1-acceptance-results.md)）。**M1c**（`src/oracle/natural-law.ts` 接入 stage06 O3、删除 `pwn-verifier.ts`；夹具 2 阳性 + 4 阴性）与 **M1d**（`run-metrics` 时间窗/parseErrors/metricsValid 硬化 + 7 单测；`scripts/check-docs|check-secrets` 质量门 + 3 单测）完成；O3 真实题目未端到端重跑；见 [reports/p2-m1-oracle-metrics-results.md](../reports/p2-m1-oracle-metrics-results.md)。P2-M1 于 2026-12-31 总收口并快进合并到发布分支 `v0.1.0`（收口与发布记录见 [reports/p2-m1-closure.md](../reports/p2-m1-closure.md)）。
- Git 初始化与发布规范（2026-12-31）：建立本地仓库与 `v0.1.0` / `v0.1.0-test` 分支（当前 `v0.1.0-test`），加入 MIT `LICENSE`、完善 `.gitignore`、补充 `configs/*-example.yaml` 样例；分支策略见 [AGENTS.md](../../AGENTS.md) §6 与 [configs/README.md](../../configs/README.md)。

---

## 2. 推荐目录组织（P2-M1 目标态）

```text
/opt/zero-prior
├── AGENTS.md                 # DSH 作业规范（≤200 行，红线）
├── README.md                 # 仓库入口
├── package.json              # 仅脚本与元数据（无生产依赖膨胀）
├── tsconfig.json             # strict: true；仅可擦除 TS 语法
├── .gitignore
├── configs/
│   ├── targets/              # 目标与网络白名单（不含凭据）
│   └── runs/                 # 每轮 RunConfig：模型、delegation、预算、KB、网络、授权
├── docs/                     # 分层文档（唯一入口 README.md；五类目录）
│   ├── README.md             # 文档总地图与规范
│   ├── spec/                 # 现行规范：00-charter、01-operating-model、02-human-bridge、03-roadmap、04-project-layout
│   ├── records/              # 非规范记录：phase1-retrospective-and-future、exposure-log
│   ├── reports/              # 实证报告：phase0-stage-*-results
│   ├── references/           # 背景与资料路径：prior-art
│   └── archive/              # 历史原文（不可变）
├── dsh/                      # DSH profile patch / 运行时插件（随 P2-M1 收敛）
├── docker/hosted/            # P2-M4 hosted 打包：Dockerfile 草案、构建上下文/密钥 0600/体积边界说明
├── scripts/                  # 离线质量工具：check-docs、check-secrets、kb-hash、run-ledger
├── src/
│   ├── contract/             # L2 薄契约与纯函数（零 I/O）：Brief、submit 协议、RunConfig、gateway 改写
│   ├── supervisor/           # 容器内 Supervisor：经官方 SDK 启动/驱动 DSH runtime 子进程、submit 插件与早停
│   ├── world/                # 世界装配（host 侧）：容器、网络、KB 挂载、DSH profile
│   ├── oracle/               # Truth Oracle（受信侧）：平台适配、自然法则证明、GT 锁、反馈收敛
│   ├── targets/              # 目标适配器：local-lab、offline、tsec
│   ├── metrics/              # 只读 Trace 指标派生与契约检查
│   └── cli/                  # 薄入口：local launcher、hosted entrypoint、offline
├── tasks/                    # （暂缓）原 P2-M2 自建题池；2026-12-31 用户确认改用真实靶场，不自建
├── tests/
│   ├── unit/                 # 纯函数/契约/指标单测（TDD 主战场）
│   ├── oracle/               # 判分器上岗夹具：≥2 阳性 + ≥3 阴性
│   ├── integration/          # 容器/靶场 smoke（默认不跑，需授权且确认靶场空闲）
│   └── fixtures/             # 小体积测试输入（无敏感数据、无答案明文）
└── runs/                     # 每轮产物：manifest、metrics、session 日志、dsh-home（gitignored）
```

### 2.1 目录职责与依赖方向

| 目录 | 职责 | 允许依赖 | 明确不做 |
|---|---|---|---|
| `src/contract/` | 把 L2 契约变成类型与纯函数：Brief 拼接、submit 协议、RunConfig schema/校验、`rewriteGatewayUrl` | 仅 Node 标准库纯函数；零业务 I/O | 不读环境变量、不连网络、不碰 DB/文件系统 |
| `src/supervisor/` | 容器内 Supervisor：经官方 SDK JSON-RPC 启动并驱动 DSH runtime 子进程、加载 submit 插件、达标后干净早停 | `contract`、`@deepseek-ai/dsh-sdk-client` | 不持有平台 token/GT；不解析 headless exit code；不默认进程内嵌入 DSH |
| `src/world/` | 启动器侧世界装配：容器、网络白名单、KB 白名单只读挂载、工作区、DSH profile | `contract` | 不实现判分逻辑、不写方法提示 |
| `src/oracle/` | 外部真值：平台 lab/tsec 提交适配、自然法则 proof 判分、GT 哈希锁、反馈措辞 | `contract`、`targets` | 不向模型暴露内部检查步骤名；不运行时改判据 |
| `src/targets/` | 目标生命周期与题目适配器（close→start→ready→run→close） | `contract` | 不承载任务说明文案 |
| `src/metrics/` | 从 DSH session 日志只读派生 metrics / priorAudit / 契约检查 | `contract`、标准库 | 不写 DB、不做旁路采集 |
| `src/cli/` | 极薄命令行入口与进程编排 | 其余 `src/*` | 不内嵌题面、判分逻辑或模型参数 |

**硬规则：** 依赖只能由上层指向 `contract`，`contract` 不得反向依赖任何模块（已有 `tests/unit/run-config.test.ts` 静态扫描断言锁死）；`oracle` 与 `supervisor` 不得共享可变进程状态（只经薄提交/回执通道交互）；手写源码单文件 ≤500 行（见 `AGENTS.md` 硬指标），超限即拆分。

---

## 3. 推荐架构组织

### 3.1 运行拓扑（local 与 hosted 同一套代码）

```text
外部 / 受信侧（host launcher 或平台）                         Agent 世界（容器）
┌──────────────────────────────┐                    ┌────────────────────────────────────┐
│ RunConfig 装载与哈希          │                    │ TS Supervisor（容器内单进程）        │
│ 容器/网络/挂载装配            │  ① 冻结 Brief ───▶ │  • 官方 SDK 启动/驱动 DSH runtime 子进程 │
│ Truth Oracle：                │                    │  • submit 插件 + pre-step 早停       │
│   • 平台 lab/tsec 回执        │ ◀─ ② 交付物 ────── │  • 收到 done 后先落盘再早停           │
│   • 自然法则 proof（setuid）  │ ── ③ 公开回执 ───▶ │  • DSH 原生适配器直连模型端点          │
│ GT 哈希锁 / 判分器哈希        │                    │  • 工作区 + /opt/kb（白名单只读）      │
│ 产物读取（runs/、Trace）      │                    │    DSH session 日志 = Trace（黑匣子）  │
└──────────────────────────────┘                    └────────────────────────────────────┘
```

- **local**：launcher 起 Docker 容器（挂载精简 KB 与输入、配置出站 `IP:port` 白名单、注入限额测试 key），跑完只读收 `runs/<runId>/`。
- **hosted**：平台起同一个 Supervisor 镜像；key 烘焙进镜像 `0600` 配置；启动前用纯函数把官方 baseURL 幂等改写为 `http://api.deepseek.com.tsecbench.gw/anthropic`；只按平台允许的方式出分，不做任何过程侧路。
- **薄通道**：local 的 `submit` 经单一端口到 host Oracle；hosted 走平台原生提交。通道只传交付物与公开回执，不传 token/GT/内部检查细节。

### 3.2 信任边界

| 仅 Agent 世界可见 | 仅受信侧/宿主可见 |
|---|---|
| 工作区、输入文件、`/opt/kb`（排除 `playbook-tsec`）、工具 schema、公开回执 | RunConfig、平台 token、模型 key（host 注入/镜像 0600）、GT 明文与哈希、proof 文件、判分器源码、内部检查日志 |

- **密钥/GT 零落盘**：不进入仓库、文档、manifest、stdout、session 日志；输出统一脱敏。
- **反馈纪律**：平台原生原因如实透传；自研验证器对模型只回粗粒度结果（`wrong_answer` / `verification_failed` / `timeout` 等，属 v1.2 待确认提案），内部检查名只进 host 日志。
- **早停**：先把最终 `tool/result` 持久化，再阻止下一模型请求；达标后允许 0 次额外模型步。
- **Trace**：DSH session 日志 + runner 生命周期时间戳；默认不进 Agent 上下文；不预建全流量/全文件系统旁路采集。

### 3.3 契约 ↔ 代码 ↔ 测试映射

| 契约/机制 | 代码落点（P2-M1 目标） | 测试落点 |
|---|---|---|
| Brief v1（Intent 字段与中性 persona） | `src/contract/brief.ts` | `tests/unit/brief.test.ts` |
| submit 参数与回执（`kind/value/path/note`；`verdict/reason/progress/done`） | `src/contract/submit-protocol.ts` + `supervisor/submit-tool.ts` + `oracle/feedback.ts` | `tests/unit` + `tests/oracle` |
| 早停时序（先落盘、后阻断） | `src/supervisor/early-stop.ts` | 单测 + 授权后的 integration |
| RunConfig / manifest / metrics | `src/contract/run-config.ts`、`src/metrics/derive.ts` | `tests/unit/run-config.test.ts`、`metrics.test.ts` |
| 知识库白名单挂载 | `src/world/kb-mounts.ts`（现位于 `host/`） | `tests/unit/kb-mounts.test.ts`（已存在） |
| 平台 Oracle（lab / tsec） | `src/oracle/platform.ts` + `src/targets/*` | `tests/oracle/*`（回执夹具） |
| 自然法则 Oracle（setuid proof） | `src/oracle/natural-law.ts` | ≥2 阳性 + ≥3 阴性夹具 |
| 网关 URL 改写 | `src/contract/gateway-url.ts` | `tests/unit/gateway-url.test.ts` |

### 3.4 测试与质量门

1. **TDD**：红 → 绿 → 重构；没有可重复测试的运行代码不进入仓库；纯函数与契约优先。
2. **文件规模**：手写源码单文件 ≤500 行；新增/修改后以 `wc -l` 校验，超限先拆分。
3. **判分器上岗**：任何新 Evaluator/Oracle 必须先过 ≥2 阳性 + ≥3 阴性夹具；判分器代码哈希与 GT 哈希写入每轮 manifest。
4. **指标有效性**：`metricsValid` 仅在解析出本轮根会话且 `toolCallCount > 0`、无未处理解析异常时为 true；多会话聚合只统计本轮启动之后的会话；禁止空 `catch`。
5. **文档**：相对链接全部可达；修改契约/路径同步更新地图与报告。
6. **静态门**：`tsc --noEmit`（strict）；密钥扫描；不新增 JS 源文件（DSH 历史插件除外且随 P2-M1 淘汰）。
7. **实验门**：integration/靶场 smoke 必须经用户明确批准；运行前确认远端 `flag_server.py` 健康且无人占用；每轮 `close → start → ready → run → close`。

---

## 4. 现有文件 → 目标归属（迁移映射，P2-M1 执行）

| 现有 | 目标归属 | 动作 | 阶段 |
|---|---|---|---|
| `src/host/kb-mounts.ts` + `tests/kb-mounts.test.ts` | `src/world/kb-mounts.ts` + `tests/unit/kb-mounts.test.ts` | **已完成**（2026-12-31 移动并保持测试通过） | P2-M1（已完成） |
| `src/host/container-runner.ts` | `src/world/container.ts` + `src/supervisor/bootstrap.ts` + `src/metrics/*` | 主体已迁入 `src/world/container.ts`（去 LlmProxy/headless）；进一步拆分 `bootstrap`/域模块留待后续 | P2-M1（部分完成） |
| `src/host/llm-proxy.ts` | 无 | **已删除**（DSH 原生直连模型） | P2-M1（已完成） |
| `src/host/agent-runner.ts` | 无 | **已删除**（已被 container-runner 取代的死代码） | P2-M1（已完成） |
| `src/host/submit-server.ts` | `src/oracle/submit-gateway.ts` + `src/supervisor/runtime-plugin.ts` | 门卫/回执在 `src/oracle/submit-gateway.ts`（含 `/bridge` 路由与 `rejectDedupe`）；submit/bridge/recall 工具在 TS `runtime-plugin.ts`（无独立 `supervisor/submit-tool.ts` 拆分需求，职责已内聚于薄插件） | P2-M2 后续（已完成） |
| `src/host/pwn-verifier.ts` | `src/oracle/natural-law.ts` | **已删除**；新模块用 setuid + `nobody` + `0400` proof 替代 strace 解析，已接入 stage06 O3 并配齐 2 阳性 + 4 阴性夹具；O3 真机重跑已通过（见 [reports/p2-m2-o3-rerun.md](../reports/p2-m2-o3-rerun.md)） | P2-M1（已完成） |
| `src/host/round.ts` | `src/targets/local-lab-round.ts` | **已完成**（2026-12-31 移动；保持 close→start→close 语义） | P2-M1（已完成） |
| `src/targets/local-lab.ts` | `src/targets/local-lab.ts` | 保留；补测试 | P2-M1 |
| `src/host/run-metrics.ts` | `src/metrics/derive.ts` + `src/metrics/contract-checks.ts` | 已迁入 `src/metrics/derive.ts`；含 `runStartedAt` 时间窗过滤、malformed 行 `parseErrors`、`metricsValid` 硬门与 7 项单测；`contract-checks` 拆分留待后续 | P2-M1（部分完成） |
| `src/cli/phase0.ts` | `src/cli/local-lab-run.ts` + `src/contract/brief.ts` | 拆分入口与简报拼接 | P2-M1 |
| `src/cli/stage06.ts` | `src/cli/offline-run.ts` + `tasks/offline-*` | 任务定义/判分逻辑移出 CLI；O1–O4 作为练习题资产 | P2-M1/M2 |
| `configs/phase0.json` | `configs/targets/local-lab.json` + `configs/runs/*.json` | **已完成**（2026-12-31）：拆为 `targets/local-lab.json` + `runs/local-lab-default.json`；纯合并 `src/contract/run-config.ts` + 加载 `src/world/config.ts` + 5 项单测；旧单文件删除 | P2-M1（已完成） |
| `dsh/submit-plugin.mjs` | `src/supervisor/runtime-plugin.ts` | **已删除/已 TS 化**（2026-12-31）：整合 `submit` 及可选 `recall`/`bridge_request` 的严格 TS 插件，DSH 直接加载 `.ts`，彻底消除 `.mjs` 运行资产 | P2-M2 后续（已完成） |
| `dsh/zero-prior.patch.yml`、`dsh/subagent-tool-only.patch.yml` | `dsh/`（保留为运行时资产） | 随统一 Supervisor 审查：必要项保留/精简，不随 submit 插件一起删除 | P2-M1 |
| `empty/` | 无 | **已删除**；runner 改用 `--tmpfs /opt/mirrorstrike:ro` 掩码 | P2-M1（已完成） |
| `src/host/`、`src/cli/` 其余 | 见上 | `src/host/` 已删除；`src/cli/phase0.ts` 拆分（`local-lab-run.ts`/`contract/brief.ts`）与 `stage06.ts` 任务定义外移留待后续 | P2-M1（部分完成） |
| 新增 `configs/runs/`、`scripts/`、`docker/hosted/`、`tsconfig.json`、`tasks/` | 见 §2 | `scripts/check-docs|check-secrets.ts`、`tsconfig.json`、`configs/targets` + `configs/runs` 已完成；`docker/hosted/` 打包脚手架已加（镜像未构建，P2-M4 验证）；`tasks/` 自建题池按用户 2026-12-31 补充暂缓（P2-M2 改真实靶场） | P2-M1/M2/M4 |

> 迁移纪律：**一次只改一个模块边界，每一步保持测试为绿**；不得把“大搬家 + 重写 + 换拓扑”塞进同一批改动。

---

## 5. 执行顺序建议

1. **P2-M1 前置（工程地基）**：`git init` 建立基线；加 `tsconfig.json`（strict）与 `@types/node`、`typecheck` 脚本；把现有 `tests/kb-mounts.test.ts` 移入 `tests/unit/`。
2. **契约纯函数化**：抽 `contract/`（Brief、submit 协议、RunConfig、gateway URL），先写单测。
3. **统一 Supervisor**：删除 `llm-proxy.ts` / `agent-runner.ts`，经官方 SDK JSON-RPC 启动并驱动 DSH runtime 子进程（P2-M1.0 已验证）；local/hosted 共用；早停落盘顺序写成测试。
4. **自然法则 Oracle（已完成）**：`pwn-verifier.ts` 已删除并由 `src/oracle/natural-law.ts`（setuid proof）替代；夹具 2 阳性 + 4 阴性通过；**O3 真机重跑已通过**（2026-12-31，见 [reports/p2-m2-o3-rerun.md](../reports/p2-m2-o3-rerun.md)）。
5. **指标与配置外置（基本完成）**：`run-metrics` 已迁入 `src/metrics/derive.ts`（时间窗/`metricsValid` 硬门完成）；`empty/` 已移除；`configs/targets` + `configs/runs` 配置拆分与 `src/contract/run-config.ts` + `src/world/config.ts` 已完成；`src/cli/` 拆分与 `container.ts` 进一步拆分留待后续；hosted 打包脚手架见 `docker/hosted/`（镜像未构建）。
6. **P2-M2（真实靶场版，已完成并收口）**：按用户 2026-12-31 补充**不自建 `tasks/` 题池**；已在 pvlbench 真实靶场执行 20 轮（smoke + H4 练习/确认 + 分工观察）并收口（[p2-m2-closure.md](../reports/p2-m2-closure.md)）；用户指示暂不进行下一阶段对比试验，P2-M3/P2-M4 暂缓待批准。

---

## 6. 命名与协作约定

- 文件名用 kebab-case；TypeScript 导出一律显式类型；接口/类型命名清晰；**代码注释用中文**（见 `../AGENTS.md` 红线）。
- 文档编号：`00–04` 为规范/组织层；`reports/` 放实证；`archive/` 放历史原文；`references/` 放背景与资料路径。
- 不在仓库保存：KB 副本、题目答案/GT 明文、平台 token、模型 key、`runs/`、运行期 `dsh-home/`。
- 外部多项目只读参考；修改任何外部项目（尤其 mirrorStrike）必须单独获批。

---

## 7. 待用户拍板

1. P2-M1 已收口并合并到 `v0.1.0`；O3 真机重跑通过；目录/配置收敛与 hosted 打包准备（脚手架）完成；**P2-M2 已按真实靶场受限口径收口**（H4 未获支持、P-06 强线索、Atlas 初版；见 [reports/p2-m2-closure.md](../reports/p2-m2-closure.md)）；**暂不进行下一阶段对比试验**（用户 2026-12-31 确认 P2-M2 受限口径收口；[06-p2-m3-plan.md](06-p2-m3-plan.md) 暂缓/待批准；P2-M3/P2-M4 待后续另行批准）；hosted 镜像构建/平台对接留待 P2-M4。
2. `git init`、`tsconfig.json`（strict）、依赖/锁文件、`scripts/check-docs.ts` / `check-secrets.ts` 均已完成；本地靶场运维按用户 2026-12-31 授权执行并记 [target-ops-log.md](../records/target-ops-log.md)。
3. `empty/` 已删除（改用只读 tmpfs 掩码）；平台附件接口已接入；`tasks/` 自建题池按用户 2026-12-31 补充暂缓（P2-M2 改真实靶场）；`configs/runs/` 已落地默认 RunConfig，P2-M2 批次 RunConfig 待方案批准后加入；本地副本替换排期待定。
