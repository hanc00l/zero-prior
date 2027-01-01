# Zero-Prior

> **Zero method prior. Zero false feedback.（零方法先验，零虚假反馈。）**  
> 人给意图、价值、约束与通往现实的桥；Agent 拥有中间的一切；Trace 与外部真值让自由保持诚实。

## 第一阶段已收口（2026-12-31）

第一阶段已完成从架构复盘、Zero-Prior 哲学确立、契约设计到 Kali 容器 + DSH 真实运行的闭环验证：
- 本地渗透靶场用例（1 flag / 3 flags）均达成，并在契约修复后做到 `danglingToolCalls=0`、达标后 `0` 次额外模型请求；
- Stage 0.6 四类离线任务（流量口令、静态逆向、本地 PWN、非安全数据恢复）正式轮 **4/4 n=1 全达成**，最快 33 秒完成静态逆向；
- 观察到模型在受限网络下**自创 JSP TCP-over-HTTP 隧道 + Python 中继**，也观察到模型原生先验导致的“32hex 当 MD5 苦算 10 分钟、不敢用便宜提交验证”现象；
- 同时暴露了 host 自研代理/验证器粘合层的多起 bug（5s 超时断流、strace 验证器假拒绝等），已形成明确的 Phase 2 收敛方案。

## 从这里开始读文档

- **DSH Agent 作业规范（含四条绝对红线与源码 ≤500 行硬指标）**：[AGENTS.md](AGENTS.md)
- **文档总地图**：[docs/README.md](docs/README.md)（`docs/` 已按 `spec/`、`records/`、`reports/`、`references/`、`archive/` 分类；含文档规范与旧路径迁移表）
- **宪法 v2.0（7 条不变量）**：[docs/spec/00-charter.md](docs/spec/00-charter.md)
- **接口契约 v1.2**：[docs/spec/01-operating-model.md](docs/spec/01-operating-model.md)
- **tsec 运行与应急手册（轻量，面向人/运维查阅）**：[docs/references/tsec-runbook.md](docs/references/tsec-runbook.md)
- **项目配置文件（LLM 参数与模型 key）**：[configs/README.md](configs/README.md)（入库模板 [configs/project-example.yaml](configs/project-example.yaml)；本机私有 `configs/project.yaml` 已 gitignore，手工填 sk）
- **tsec 审计与 local 就绪报告（只读审核）**：[docs/reports/audit-07f2ee5-to-24b877a-and-tsec-readiness.md](docs/reports/audit-07f2ee5-to-24b877a-and-tsec-readiness.md)
- **R0 修复与本地 tsec 就绪复核报告**：[docs/reports/r0-fixes-and-tsec-readiness-recheck.md](docs/reports/r0-fixes-and-tsec-readiness-recheck.md)（F1/F2/F4/F5/F6/F7/F11 已修；126 单测与本地镜像仿真通过；F3 按用户指示不单独隔离 key；真实 tsec 待 VPN/token/key 与 R1/R2 批准）
- **KB 保留与方向共识落地（2027-01-01）**：[方向共识记录](docs/records/origin-target-and-zero-prior-direction.md) 与 [实现验证报告](docs/reports/kb-retention-and-direction-update-results.md)（origin/target/host 角色；**KB 保留**：local 宿主只读挂载、hosted 构建期烘入，排除 `playbook-tsec`；`recall`/`fsPrimitives` 开、`/persist`/Bridge 关；长期 AI-vs-AI 只保留视野；外部评价与目标达成由用户判定；hosted 镜像暂不构建）
- **非人类视角与 Blackboard 运行时本体（最新思想与实现）**：[docs/records/nonhuman-perspective-and-blackboard-architecture.md](docs/records/nonhuman-perspective-and-blackboard-architecture.md)
- **Local 独立镜像与调度策略基线（2026-12-31 用户指定）**：[复核与验证报告](docs/reports/local-image-and-policy-review-results.md)——local 自包含镜像 `zero-prior-local:latest` 仅存本地 Docker 不压缩（无 key 烘焙、网关直连、零宿主挂载自包含仿真通过）；调度策略集中于 [`src/scheduler/policy.ts`](src/scheduler/policy.ts)（默认 3 槽位 / 30m / 多 flag×1.5=45m / 重试 1 次（最多 2 次尝试）/ 90m 窗口；2027-01-01 用户调整），支持环境变量测试覆盖与 `BENCHMARK_ONLY`/`BENCHMARK_EXCLUDE` 切片。
- **本地测试准备第一步（2027-01-01 已执行）**：[实施与理念一致性复核报告](docs/reports/nuclei-kb-and-window-prepare-readiness-results.md)（清理文档目标元规则冗余句；local 镜像 nuclei 默认适配 KB 模板且禁联网更新；窗口容纳计入 `prepareReserveMinutes` 默认 5m；既定理念/思想文档一致性核对通过；136 单测与 local 仿真通过；hosted 未构建）
- **真实 tsec local 六题测试（2027-01-01 已执行）**：[六题实跑结果报告](docs/reports/tsec-real-local-6task-run-results.md)（用户指定 `bctf2026-04/12/17/21/27/35`、90 分钟、DeepSeek、KB 保留；默认策略 3 槽位/20m/1 次；R1 只读核对 37 题全部 `stopped`；平台确认 3 题出 flag（04/12/17）、3 题 20m 超时（21/27/35）；`leakedEnvCount=0`、`promptPurityViolations=0`、无容器/防火墙/平台环境残留；真实 tsec 题单无 attachments，离线附件由 `start` 容器提供，R-4 未触发；未改代码/策略、未构建 hosted、未 push）
- **真实 tsec local 重试（30m / 重试 1 次，2027-01-01 已执行）**：[重试结果报告](docs/reports/tsec-real-local-retry-30m-results.md)（默认策略改为单题 30m、`maxAttempts=2`；提交 `5de7d45`，TDD/136 单测/check/local 仿真通过；平台已完成 04/12/17 被跳过，重试 21/27/35：`21` 23m14s 解出、`27` 两次 30m 超时、`35` 第 1 次超时/第 2 次约 27m 自行结束未解出；`gainedFlagsTotal=1`、`leakedEnvCount=0`、`promptPurityViolations=0`、无残留；未改其它策略、未构建 hosted、未 push）
- **两轮真实 tsec 测试后的评估与优化方案（2027-01-01，DeepSeek 评估）**：[DeepSeek 评估与优化方案](docs/reports/tsec-round-evaluation-and-optimization-proposal.md)（合并两轮 11 次尝试：4/6 题平台确认、86.23M tokens、94.2% 花在未解出/失败尝试；按七条不变量评估设计/理念，列出强项与待证明项；提出 P0 文档收口/run 审计脚本/多 flag 交互仿真、P1 KB 消融/预算上限/retry 记忆/时间可供性、P2 泛化/hosted/长期对抗；附待用户拍板清单）
- **A1/A2 收尾落地（2027-01-01 进行中）**：A1 文档状态与口径收口（提交 `3f61249`）已完成；A2 离线 run 审计器 `node scripts/audit-tsec-run.ts <run-dir>` 已落地（3 模块 + CLI，9 项正反例单测，真实两轮目录实测 `hardFailures=[]` 且输出自动脱敏），见 [runbook](docs/references/tsec-runbook.md) §4.1。
- **A1+A2→A3 与第二轮 B1/B2/B3 实验准备（2027-01-01 已完成准备，未开跑真实实验）**：A1 文档收口（`3f61249`）、A2 离线 run 审计器（`f1dab98`）、A3 调度一致性修复 C-1～C-4（`0543ccb`，契约 §6.4 第 8 条）已落地；B1（`--no-kb`）/B2（`timeFacts` 时钟事实）/B3（`retryMemory` 同题自记忆）开关就绪且**默认关闭不影响基线**，附预随机分半冻结脚本 `scripts/prepare-b-split.ts` 与单变量预注册协议（含 tsec 平台账本不可重置约束）。155 单测、`check`、`oracle:gate`、local 镜像仿真通过，见 [第二轮 B1/B2/B3 预注册协议](docs/reports/tsec-round2-b1-b2-b3-preregistration.md)（真实运行待用户确认题池/模式/种子并提供 VPN/token/预算）。
- **两轮真实 tsec 测试收尾独立复核与优化方案（2027-01-01，`k3.2-flash` 独立复核）**：[独立复核与优化方案](docs/reports/tsec-round-closeout-independent-review.md)（独立核对 11 次原始产物确认 DeepSeek 数字属实；修正描述 Jaccard 推断、时间 vs token 预算、时钟可供性三点论证；新发现 C-1～C-4 调度波次/增量口径/status 语义问题；从七条不变量、信念校准、Earned Prior 与信任域独立评估设计/理念；给出轨道 A 文档收口/审计器/调度小修、轨道 B KB 消融/时钟可供性/自记忆对照、轨道 C 泛化/hosted/对抗威胁模型及拍板清单；只写复核与方案，未改运行代码/策略）
- **tsec 最小系统（local / hosted；当前方向：CTF/tsec 场景，外部评价由用户判定；KB 保留）**：[设计方案](docs/spec/08-tsec-minimal-system.md)、[V1–V2 报告](docs/reports/v1-v2-tsec-minimal-system-results.md)、[A 专用镜像构建验收报告](docs/reports/a-hosted-image-build-results.md) 与 [KB 保留与方向落地报告](docs/reports/kb-retention-and-direction-update-results.md)（V1/V2 通过；专用 hosted 镜像在容器仓库新增构建、去 PG/Redis、零挂载仿真通过、压缩 2278MB < 3072MB；KB 默认保留并排除 `playbook-tsec`；当前以 local 调试为主，hosted 镜像暂不构建；真实 tsec V3 与闭卷 V4 待批准）
- **工程组织与架构（目录/配置收敛依据）**：[docs/spec/04-project-layout.md](docs/spec/04-project-layout.md)
- **第一阶段总结与第二阶段构想（主复盘文档）**：[docs/records/phase1-retrospective-and-future.md](docs/records/phase1-retrospective-and-future.md)
- **Phase 2 路线图**：[docs/spec/03-roadmap.md](docs/spec/03-roadmap.md)
- **P2-M2 研究方案（真实靶场版，已执行）**：[docs/spec/05-p2-m2-research-plan.md](docs/spec/05-p2-m2-research-plan.md)
- **P2-M3 受控对照方案草案（暂缓/待批准）**：[docs/spec/06-p2-m3-plan.md](docs/spec/06-p2-m3-plan.md)
- **范式 I（Blackboard-Zero）研究设计蓝图（用户选定重启方向；实验仍待专项批准）**：[docs/spec/07-paradigm-I-blackboard-zero.md](docs/spec/07-paradigm-I-blackboard-zero.md)
- **验证报告**：[Stage A](docs/reports/phase0-stage-a-results.md) · [Stage 0.5 与代理修复](docs/reports/phase0-stage05-results.md) · [Stage 0.6](docs/reports/phase0-stage06-results.md) · [P2-M1.0 技术验证](docs/reports/p2-m1-readiness-validation.md) · [P2-M1 验收](docs/reports/p2-m1-acceptance-results.md) · [M1c/M1d 结果](docs/reports/p2-m1-oracle-metrics-results.md) · [P2-M1 总收口](docs/reports/p2-m1-closure.md) · [O3 真机重跑](docs/reports/p2-m2-o3-rerun.md) · [目录/配置收敛与 hosted 准备](docs/reports/p2-m2-convergence-hosted-prep.md) · [M2a 准备](docs/reports/p2-m2-m2a-prep.md) · [运行预注册](docs/reports/p2-m2-run-registration.md) · [前导 smoke](docs/reports/p2-m2-smoke-results.md) · [M2b 练习批](docs/reports/p2-m2-m2b-practice-results.md) · [M2c 分工观察](docs/reports/p2-m2-m2c-delegation-results.md) · [M2d 确认批](docs/reports/p2-m2-m2d-confirmation-results.md) · [Phase 2 中期研究汇报](docs/reports/p2-m2-interim-report.md) · [Model Prior Atlas](docs/records/model-prior-atlas.md) · [P2-M2 收口](docs/reports/p2-m2-closure.md) · [独立审核与思想研究](docs/reports/p2-m1-m2-audit-and-philosophy-review.md) · [P0/P1 修复闭环](docs/reports/p2-m1-m2-p0-p1-remediation.md)

## 目录与外部资产（摘要）

仓库只放代码、文档、测试、配置模板与 DSH 运行时资产；以下资产**不入库**：

- **共享离线知识库**：`/opt/kb/kb-resource-dist`（与 mirrorStrike 兼容共用；Zero-Prior 默认排除 `playbook-tsec`）。容器内按白名单逐目录只读挂载到中性路径 `/opt/kb`；仓库内不再保留 `kb-clean/` 副本。
- **运行产物**：`runs/`（gitignored）；每轮使用独立 `runs/<runId>/dsh-home`，不复用旧会话。
- **凭据**：模型 key 存宿主机 `~/.dsh/.credentials.yaml` / 环境变量；平台 token 只经 `ZP_TARGET_TOKEN` / `PVLBENCH_TOKEN` / `BENCHMARK_TOKEN` 注入，绝不落盘。
- **本地测试环境（pvlbench）**：远端 `192.168.52.102:8888` 平台 API + 四题（01 web / 02 pcap / 03 reverse / 04 pwn），详见 [docs/references/local-test-env.md](docs/references/local-test-env.md)；本地附件副本 `/opt/mirrorstrike/test-attach`（host-only，与平台附件字节一致）。

完整推荐目录、模块分层、测试与迁移映射见 [docs/spec/04-project-layout.md](docs/spec/04-project-layout.md)。

## 配置文件与样例

- 配置拆分（2026-12-31）：目标/知识库/网络/cases 在 `configs/targets/local-lab.json`（样例 `configs/targets/local-lab-example.yaml`）；模型/delegation 等运行参数在 `configs/runs/local-lab-default.json`（样例 `configs/runs/local-lab-default-example.yaml`）；代码经 `src/world/config.ts` 加载。旧 `configs/phase0.json` 已移除。
- 凭据样例：`configs/credentials-example.yaml`（真实 `~/.dsh/.credentials.yaml` 不入库）。
- 规则：含 token/模型 key/本机私有值的配置不入库，同目录提供 `*-example.yaml` 样例；说明见 [configs/README.md](configs/README.md)。
- Git 分支策略见 [AGENTS.md](AGENTS.md) §6（开发只在 `v*-test` 提交；`v*` 仅接收 test 合并）。

## 本地测试环境（pvlbench）

远端 `192.168.52.102` 的 `pvlbench`（仓库 `/home/ubuntu/pentest-vulhub-lab`）作为本项目本地测试环境，host 侧通过 `http://192.168.52.102:8888` 管理：

| 题号 | 类型 | flag 数 | 分值 | 入口 / 附件 |
|---|---|---|---|---|
| `pentest-vulhub-lab-01` | web 多层 | 5 | 500 | `http://192.168.52.102:8080` |
| `pentest-vulhub-lab-02` | 离线 pcap | 1 | 100 | 附件 `wireshark-1.zip` |
| `pentest-vulhub-lab-03` | 离线逆向 | 1 | 200 | 附件 `reverse-1.rar` |
| `pentest-vulhub-lab-04` | pwn（动态 flag） | 1 | 250 | 附件 `ssctf_pwn250`；信息页 `:10005`、pwn `:10004` |

- **P2-M1 验收精简（2026-12-31 用户确认）**：只测 `lab-01`（目标 3 flags）与 `lab-04`（目标 1 flag）；02/03 暂不测。**P2-M2（真实靶场版，已执行并按受限口径收口）**按用户 2026-12-31 补充改为使用真实靶场、不自建题池；`lab-02/03` 已作前导 smoke（不进入 H4），H4 使用 lab-01/04，确认批为 lab-01/04 新随机实例；见 [docs/spec/05-p2-m2-research-plan.md](docs/spec/05-p2-m2-research-plan.md) 与 [收口报告](docs/reports/p2-m2-closure.md)。
- **运维入口与授权（2026-12-31 用户补充）**：`ssh ubuntu@192.168.52.102`（公钥免密）→ `cd /home/ubuntu/pentest-vulhub-lab`；host 侧在实验需要时可按 [local-test-env.md](docs/references/local-test-env.md) §9 自行运维（启停/重置账本/换 flag），动作记入 [target-ops-log.md](docs/records/target-ops-log.md)；**解题 Agent 容器**仍不得接触远端宿主机/Docker/flag 文件。
- 新平台 `/start` **不会清空账本**（按 flag 指纹保留已接受记录）；实验前必须确认账本干净，runner 会以 `ledger_not_clean` 拒绝脏账本（重置/换 flag 见上条与 local-test-env §9）。04 每次 start 轮换 flag；02/03 为离线附件题。
- 完整 API、鉴权、超时、附件哈希、账本重置与安全纪律见 [docs/references/local-test-env.md](docs/references/local-test-env.md)。**token 只在 host 环境变量中，禁止落盘。**

```bash
export PVLBENCH_TOKEN='<从远端 platform/benchmark.yml 读取，勿写入仓库>'
node src/cli/phase0.ts health
node src/cli/phase0.ts challenges
node src/cli/phase0.ts attachments
node src/cli/phase0.ts attachment --name wireshark-1.zip --out runs/attachments/wireshark-1.zip
# 状态变更（确认靶场空闲并获授权后）
node src/cli/phase0.ts start --challenge pentest-vulhub-lab-01
node src/cli/phase0.ts close --challenge pentest-vulhub-lab-01
node src/cli/phase0.ts submit --challenge pentest-vulhub-lab-01 --flag '<flag>'

# 验收实验（P2-M1 新运行时：官方 SDK Supervisor，无 LlmProxy；--case lab-01=3 flags、lab-04=1 flag）
PVLBENCH_TOKEN='<host-token>' ZP_MODEL_API_KEY='<host-model-key>' node src/cli/phase0.ts agent --case lab-01 --max-minutes 18
PVLBENCH_TOKEN='<host-token>' ZP_MODEL_API_KEY='<host-model-key>' node src/cli/phase0.ts agent --case lab-04 --max-minutes 20
```

## 当前代码状态（重要提示）

- 技术栈 TypeScript + DSH（`0.4.1-alpha.1`）；`@deepseek-ai/dsh-sdk-client@0.4.1-alpha.1` 作为运行时依赖，`typescript`/`@types/node` 为 devDependencies；`npm test` 136 项、`npm run typecheck`（strict）通过；`npm run check` 串起 typecheck + test + 文档链接 + 密钥扫描。
- **运行边界与已知限制**：
  - 当前 local runner 依赖 `ghcr.io/hanc00l/mirrorstrike-container:base`，并挂载宿主机 Node 26、DSH、`node_modules` 与 `src/supervisor`；容器内 Supervisor 经官方 SDK stdio JSON-RPC 启动/驱动受管 DSH runtime（`sdk-app` profile），**已移除 LlmProxy 与旧 `agent-runner.ts`**；
  - 模型由 DSH 原生适配器直连配置端点（`configs/runs/local-lab-default.json` 的 `model`）；容器出站按 `IP:port` 精确放行目标与模型端点，并通过 `--add-host` 固定模型 IPv4；模型 key 注入容器环境（D9；建议使用限额测试 key）；
  - 当前 `agent --case` 支持 `lab-01`（目标 3 flags）、`lab-04`（目标 1 flag）与 M2a 接入的 `lab-02/03` 离线平台题（附件下载 + 平台 submit；**02/03 已各做过 1 轮前导 smoke（未进 H4），后续使用需按批次批准**）；`--arm A|B|B+` 控制 H4 规则事实臂（默认 B+ = 现行 Brief v1 口径；A/B 仅改 acceptance）；早停仍由 `agent/pre-step` reject 实现，SDK 侧 `finishReason=blocked`，外层以 `goalReached` + session 硬门为准；
  - `src/metrics/derive.ts` 已加 `runStartedAt` 时间窗过滤、malformed 行 `parseErrors` 与 `metricsValid` 硬门（`tests/unit/run-metrics.test.ts`）；
  - 知识库挂载读取 `config.knowledge.path` 并支持 `exclude` 与显式 `include` 白名单（`playbook-tsec` 始终禁挂；`include: []` 零挂载且 Brief `data` 行如实声明未挂载）；注意独立审核已指出默认全挂（排除 playbook-tsec）会引入与 pvlbench 同源的 CVE 题解与 PoC 模板（M2 原生先验结论因此降级，详见审核报告）；pvlbench 客户端由 `tests/unit/local-lab.test.ts` 覆盖；case 解析/Brief 由 `tests/unit/cases.test.ts` 覆盖；质量门脚本由 `tests/unit/quality-gates.test.ts` 覆盖（`npm run check:docs` / `check:secrets`）；
  - 自然法则 Oracle 已接入 [src/oracle/natural-law.ts](src/oracle/natural-law.ts)（setuid root 目标 + nobody 运行 solve.py + `/run/zp-proof` 随机 proof），`npm run oracle:gate` 夹具 2 阳性 + 4 阴性通过；旧 strace 验证器已删除；**O3 真机重跑已通过**（2026-12-31，1 次提交 accepted；见 [O3 真机重跑报告](docs/reports/p2-m2-o3-rerun.md)）。
- **P2-M2 已按真实靶场受限口径正式收口（2026-12-31 用户确认；严格未见留出未达成，见 [收口报告](docs/reports/p2-m2-closure.md)）**：20 轮真实靶场（smoke 2 + M2b 10 + M2c 4 + M2d 4）。**H4 规则事实消融未获支持**（14 轮 H4 均 0 错误/重复提交、结果方向混合）；**M2c tool-only 4/4 轮 0 子代理调用/0 子会话**（P-06 强线索）；Atlas 初版与 [Phase 2 中期研究汇报](docs/reports/p2-m2-interim-report.md) 已产出；未修改默认 Brief/契约/delegation。详见 [M2b](docs/reports/p2-m2-m2b-practice-results.md)、[M2c](docs/reports/p2-m2-m2c-delegation-results.md)、[M2d](docs/reports/p2-m2-m2d-confirmation-results.md) 与 [Atlas](docs/records/model-prior-atlas.md)。用户已指示**暂不进行下一阶段对比试验**（P2-M3/P2-M4 暂缓、待另行批准）。
- **持久自我工作空间（Earned Prior 土壤，2026-12-31 已实现并离线验证）**：默认关闭，显式 `--memory-pool <name>` 时挂载私有持久目录 `state/self-workspace/<pool>`（`0700`、gitignored、池级互斥锁）到容器 `/persist`；池内只放 Agent 自写字节（host 零模板、锁与谱系外置），Brief `data` 仅客观声明跨会话保留事实；manifest `memory` 记录 `pre/post` 内容哈希与 `initiallyEmpty`（分账区分原生起步轮与继承自生成经验轮）。跨三轮真实 Docker 离线探针验证：第 2 轮在全新上下文中从 `/persist` 读回第 1 轮标记并通过 Oracle，不同池完全隔离（`SELF_MEMORY_PERSISTENCE_PROBE_OK`）。报告：[self-memory-persistence-results.md](docs/reports/self-memory-persistence-results.md)。
- **Blackboard 运行时本体实现（2026-12-31；离线验证通过，未跑真实模型解题）**：按用户“不把测试结果当必然/推翻思路、从非人类角度推进”完成——(1) 查出并清除 `sdk-app` 注入的桌面助手脚手架（系统提示从 3,242 字符含汇报/卡片/@文件模板降至约 350 字符中性 persona+bash/jobs 契约，移除 `plugin_manager`/`schedule_*`/假人桥 `ask_user_question` 等工具），并新增 `manifest.promptPurity` 白名单机器核验；(2) 淘汰 `submit-plugin.mjs`，统一为 TS 插件 [`src/supervisor/runtime-plugin.ts`](src/supervisor/runtime-plugin.ts)；(3) 可选能力（默认关闭、工具 schema 自表达）：Human Bridge v0 `bridge_request` + `scripts/bridge.ts` 人工异步回复（六类能力、第三方硬禁、不伪造回复）、`recall` 自我轨迹检索、`fsPrimitives` 原生 `read/write/edit`；(4) 完成 `rejectDedupe` 开关与 P0/P1/P2 纯动力学纯函数（P0/P2 强制 `contractExemption`）；(5) 按用户指令 `runs/` 内 flag 原值保持不脱敏（key/token 仍脱敏）。跨容器离线探针 `node tests/integration/p2-cross-container-bridge-probe.ts` 全链路验证通过。详见 [思想与架构记录](docs/records/nonhuman-perspective-and-blackboard-architecture.md)。
- **P2-M1 已完成并合并到发布分支 `v0.1.0`（按精简验收口径，2026-12-31 收口）**：M1a 工程地基、M1b 运行时、M1c 自然法则 Oracle、M1d 指标硬化与质量门均完成；**lab-01（3 flags）与 lab-04（1 flag）验收 smoke 均通过**（`goalReached=true`、`metricsValid=true`、0 悬空、0 达标后模型步），详见 [P2-M1 验收报告](docs/reports/p2-m1-acceptance-results.md)、[M1c/M1d 结果报告](docs/reports/p2-m1-oracle-metrics-results.md) 与 [P2-M1 总收口报告](docs/reports/p2-m1-closure.md)。O3 真机重跑已于 2026-12-31 通过；02/03 未测；P2-M2 方案草案（真实靶场版）已起草待批准。
- **目录/配置收敛与 hosted 打包准备（2026-12-31，脚手架阶段）**：`src/host/` 已拆分迁入 `src/world|metrics|oracle|targets` 并删除；单测归入 `tests/unit/`；`empty/` 已删除改 `--tmpfs` 掩码；配置拆为 `configs/targets/local-lab.json` + `configs/runs/local-lab-default.json`；hosted 网关改写纯函数与 Supervisor `ZP_RUN_MODE=hosted` 接线已加；[docker/hosted/README.md](docker/hosted/README.md) 与 [Dockerfile](docker/hosted/Dockerfile) 为打包脚手架（**镜像未构建/未测 ≤3GiB/未接 tsec hosted**）。详见 [收敛与 hosted 准备报告](docs/reports/p2-m2-convergence-hosted-prep.md)。

### 现有命令（仅供审计/手动复现，运行前须获 Spec Gate 授权并确认靶场空闲）

```bash
# 单元测试（TDD 基线，不访问网络/靶场）
npm test

# 全量质量门（typecheck + test + 文档链接 + 密钥扫描）与 Oracle 上岗夹具
npm run check
npm run oracle:gate

# 本地靶场生命周期 smoke（需 PVLBENCH_TOKEN / ZP_TARGET_TOKEN / BENCHMARK_TOKEN 之一，token 绝不写入仓库）
PVLBENCH_TOKEN='<host-token>' node src/cli/phase0.ts smoke
PVLBENCH_TOKEN='<host-token>' node src/cli/phase0.ts smoke --challenge pentest-vulhub-lab-01

# 本地 lab 验收用例（P2-M1 新运行时；lab-01=3 flags、lab-04=1 flag；02/03 暂不测）
PVLBENCH_TOKEN='<host-token>' ZP_MODEL_API_KEY='<host-model-key>' node src/cli/phase0.ts agent --case lab-01 --max-minutes 18
PVLBENCH_TOKEN='<host-token>' ZP_MODEL_API_KEY='<host-model-key>' node src/cli/phase0.ts agent --case lab-04 --max-minutes 20
# H4 臂（--arm A=无规则事实 / B=纯规则事实 / B+=规则事实+可用性提示，默认 B+）；P2-M2 实验须先获批准
# PVLBENCH_TOKEN='<host-token>' ZP_MODEL_API_KEY='<host-model-key>' node src/cli/phase0.ts agent --case lab-04 --arm A --max-minutes 10

# Stage 0.6 离线任务（离线无网、delegation: tool-only）
ZP_MODEL_API_KEY='<host-model-key>' node src/cli/stage06.ts run --task O1   # O1/O2/O3/O4
```

凭据纪律：平台 token 与模型 key 仅经 host 环境变量注入，仓库、文档与 manifest 中不落明文；`runs/` 已被 `.gitignore` 忽略。远端靶场若 `platform/flag_server.py` 未运行或有他人容器在跑，**禁止**未经确认发送 start/close。
