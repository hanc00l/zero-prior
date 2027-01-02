# AGENTS.md — Zero-Prior 仓库作业规范（面向 DeepSeek Harness）

本文件面向在本仓库（`/opt/zero-prior`）工作的 DeepSeek Harness（DSH）Agent，不是人类导读。进入仓库先读本文件，再读 `docs/README.md`。与用户当轮明确指令冲突时，以用户当轮指令为准；但不得以任何口头约定绕过下面的绝对红线。

## 0. 绝对红线（不可协商；违反即判本次作业失败）

1. **本文件不得超过 200 行。** 任何修改后必须运行 `wc -l AGENTS.md`；超过 200 行必须压缩回 200 行以内。禁止通过删除或弱化红线来凑行数。
2. **中文沟通与中文注释。** 与模型的交流、沟通一律使用中文（含对话回复、子代理提示、面向模型的验收/反馈文本、提交说明）；项目内代码注释必须使用中文（标识符、协议字段、第三方 API 名可保留英文）。既有 D16 英文 persona 常量属冻结契约，未经批准不改。
3. **TypeScript + 严格语法。** 项目运行代码一律使用 TypeScript（`.ts`，ESM）：`strict: true`、显式类型、禁止 `any`（用 `unknown` 加收窄）、禁止 `@ts-ignore` 与隐式 any；只使用 Node 可擦除 TS 语法（不用 `enum`、`namespace`、构造函数参数属性）。Phase 2 首项任务补齐 `tsconfig.json`、`@types/node` 与 `typecheck` 脚本；新增代码必须可被 `tsc --noEmit` 通过。历史 `dsh/submit-plugin.mjs` 已于 2026-12-31 淘汰（由 `src/supervisor/runtime-plugin.ts` 替代）；禁止新增任何 `.mjs`/`.js` 运行源码文件。
4. **测试驱动开发（TDD）。** 先写失败测试（红）→ 最小实现（绿）→ 重构；无可重复测试的运行代码不得合入。纯函数优先。判分器（Evaluator/Oracle）任何变更必须同时提供并跑通 **≥2 个阳性对照 + ≥3 个阴性对照**。文档变更必须通过相对链接检查。禁止用“手工看过/应该没问题”替代测试；未跑测试必须明确说“未验证”。
5. **手写源码文件 ≤500 行（硬指标）。** `src/`、`tests/`、`scripts/`、`dsh/` 下的手写代码单文件不得超过 500 行；超限必须拆分模块或抽取纯函数。新增/修改后运行 `wc -l <file>` 校验。自动生成文件、JSON、文档不在此限。

## 1. 项目定位与当前阶段

- Zero-Prior：**零方法先验，零虚假反馈**（Zero method prior. Zero false feedback.）。人给意图、价值、约束与通往现实的桥；Agent 拥有中间的一切；Trace 与外部真值让自由保持诚实。
- **当前主线（2027-01-01 用户确认）**：以 **local tsec 调试** 为主；CTF 方向最小系统（`src/scheduler/`、local 独立镜像）已完成 R0 修复、R-1/R-2/R-3 更新；**KB 默认关闭**（2027-01-02 用户确认：需要时显式 `--kb`/`ZP_KB_ENABLED=1` 再启用，启用时排除 `playbook-tsec`）；**外部评价与目标达成由用户判定**；**hosted 镜像暂不构建**（后续需要托管模式时再构建）；真实 tsec local 两轮测试已于 2027-01-01 完成并收尾合入 `v0.1.0`（`8229b28`，4/6 平台确认、均为练习集，见 [首轮报告](docs/reports/tsec-real-local-6task-run-results.md)、[重试报告](docs/reports/tsec-real-local-retry-30m-results.md) 与 [独立复核](docs/reports/tsec-round-closeout-independent-review.md)）；用户批准的 A1 文档收口（`3f61249`）+ A2 run 审计器（`f1dab98`）→ A3 调度一致性修复（`0543ccb`）及第二轮 B1（`--no-kb`）/B2（`timeFacts`）/B3（`retryMemory`）准备均已完成（B2/B3 默认关，契约 §6.4 第 9 条，预注册见 [协议](docs/reports/tsec-round2-b1-b2-b3-preregistration.md)）；**第二轮真实 B1/B2/B3 已完成**（2027-01-02，模式 S 单 token 预随机分半，六臂串行；详见下文与报告）。2027-01-01～02 在用户提供新 token/VPN 后以默认基线策略重跑同 6 道练习题（8 次尝试、平台确认 4 题出 flag，27/35 两次尝试均未解出；项目配置文件 LLM 在真实 tsec local 生效），结果见 [重测报告](docs/reports/tsec-real-local-rerun-20270101-2309-results.md)。2027-01-02 按预注册协议完成第二轮 B1/B2/B3 六臂测试（模式 S 单 token 预随机分半；32 次尝试、平台确认 25/30 题解出、160,167,665 tokens；B3 臂 B 保留 1 条真实 `outside_http_targets`：Agent 直连 example.com/1.1.1.1 被拦截未成功出站），结果见 [第二轮报告](docs/reports/tsec-round2-b1-b2-b3-results.md)；30 道新接触题已登记 exposure-log，37 题中仅 `bctf2026-09` 未接触。2027-01-02 follow-up：`09` 首次接触 3/3 flags 解出（28.9m）；B3 扩大样本因平台窗口仅完成臂 A attempt1（22/34/35 均未解出），臂 B 未跑；P1 离线回放显示当前默认 30m/3 槽约 22/37 解出、候选 20m/5 槽约 30/37；P2 实测目标可回连宿主 tun0 `10.254.1.20`（十进制 IP 过 W04），Agent 容器 IP 不可达；KB 默认关闭已落地代码/测试/文档（`--kb` 显式启用）；全轮复盘与下一轮 R3 方案见 [复盘报告](docs/reports/tsec-rounds-retrospective-and-next-round-plan.md)（需用户提供全新 token/OVPN 与平台窗口）。  
  **历史阶段脉络（当时快照记录）**：P2-M1 已收口并合并到 `v0.1.0`；O3 真机重跑通过；P2-M2 已按真实靶场受限口径正式收口（用户 2026-12-31 确认；20 轮；H4 未获支持、P-06 强线索；Atlas 初版与中期汇报已出；严格未见留出未达成）；目录/配置收敛与 hosted 打包准备（脚手架）已推进；用户指示暂不进行下一阶段对比试验（P2-M3/P2-M4 暂缓、待另行批准）；独立审核后 P0/P1 修复已完成（门卫三态不污染重投、自然法则防侧信道与故障三态、契约 v1.2、Report-as-Code；见 [修复报告](docs/reports/p2-m1-m2-p0-p1-remediation.md)）；用户拍板重启研究倾向范式 I（Blackboard-Zero），蓝图见 [07](docs/spec/07-paradigm-I-blackboard-zero.md)（未批准新实验）；随后用户指示不把测试分数当必然或推翻思想、从非人类角度推进，已完成 Blackboard 运行时本体实现（淘汰 .mjs 插件、桌面脚手架清洗与 `promptPurity` 白名单核验、可选 Human Bridge v0/recall/fs 原语、跨容器离线全链路验证），见 [思想与架构记录](docs/records/nonhuman-perspective-and-blackboard-architecture.md)。用户 2026-12-31 补充：P2-M2 **使用真实靶场、不自建题池**，并授权 host 侧按需运维本地靶场（见 [local-test-env.md](docs/references/local-test-env.md) §9、[target-ops-log.md](docs/records/target-ops-log.md)）。P2-M2 方案见 [docs/spec/05-p2-m2-research-plan.md](docs/spec/05-p2-m2-research-plan.md)，结果见 [docs/reports/p2-m2-interim-report.md](docs/reports/p2-m2-interim-report.md) 与 [docs/records/model-prior-atlas.md](docs/records/model-prior-atlas.md)；收敛/打包结果见 [docs/reports/p2-m2-convergence-hosted-prep.md](docs/reports/p2-m2-convergence-hosted-prep.md)（此处“镜像未构建”为当轮快照，后续 A 切片与 local 独立镜像状态见 §8）；后续里程碑仍按 Spec Gate 等待用户明确批准。
- 未获用户明确批准的范围，**禁止**新增/修改运行代码、启动或操作靶场、运行新 Agent 实验、向远端发送 start/close/kill；用户说“继续/go on”默认仅指继续细化方案或文档，**不构成改运行代码、跑实验、操作靶场或合并推送的授权**，除非用户当轮明确给出执行动词（如“执行修复/实施/跑实验/合并/推送”）。实现完成后停下汇报，待批准再进入下一里程碑。

## 2. 先读什么（按顺序）

1. `docs/README.md` — 文档总地图（现行规范 / 报告 / 归档分层）
2. `docs/spec/00-charter.md` — 宪法 v2.0（7 条不变量；不得写入具体模型/端口/分钟数）
3. `docs/spec/01-operating-model.md` — 接口契约 v1.2（Brief/submit/RunConfig/manifest/metrics/先验分账）
4. `docs/spec/03-roadmap.md` — Phase 2 里程碑与退出验收门
5. `docs/spec/04-project-layout.md` — 目录与架构组织；改文件前必看
6. `docs/records/phase1-retrospective-and-future.md` — 第一阶段复盘与六个新思路
7. `docs/references/local-test-env.md` — 本地测试环境 pvlbench（四题平台）接口、CLI 与实验纪律

`docs/archive/` 仅作历史原文；不得把其中的旧字段、旧参数或一次性审批当作现行约定。

## 3. 仓库与外部资产边界

- 入库：`src/`、`dsh/`、`tests/`、`configs/`、`scripts/`、`docker/`（hosted 打包脚手架）、`docs/`、`README.md`、`AGENTS.md`、`LICENSE`。
- 不入库：`runs/`（每轮产物）、`state/`（Agent 跨会话持久自我工作空间 `state/self-workspace/<pool>`，私有、`0700`、自治理，host 不预置模板）、凭据、GT 明文、知识库副本、题目答案、运行期 `dsh-home/`。
- 配置文件：`configs/` 中不含凭据的实际配置可直接入库；含凭据/本机私有值的配置写入 `.gitignore`，并在同目录提供 `*-example.yaml` 样例（见 `configs/README.md`）。平台 token 与 flag/答案绝不写入任何配置文件；模型 key 默认走环境变量/凭据文件，经用户 2027-01-01 明确指令可手工填入本地私有 `configs/project.yaml`（或 `configs/*.local.yaml`，均已 gitignore 绝不提交，模板见 `configs/project-example.yaml`）。
- **知识库不在本仓库**：权威共享位置是 `/opt/kb/kb-resource-dist`（与 mirrorStrike 兼容共用）；Zero-Prior 内置排除 `playbook-tsec`（benchmark 专项策略，绝不进 Agent 世界）；容器内经白名单逐目录只读挂载到 `/opt/kb`。**2027-01-02 起默认取消 KB（用户确认；需要时再接入）**：默认不挂载；显式 `--kb`（或 `ZP_KB_ENABLED=1`）才启用，启用时 local 由调度器从宿主 KB 只读挂载、hosted 需镜像构建期烘入 `/opt/kb`；`--no-kb`/`--kb-include` 等仍可显式切换并如实先验分账（KB 含 CVE/PoC 参考资料）。禁止把 KB 或 `playbook-tsec` 复制进仓库或 Agent 工作区。
- 外部项目只读：`/opt/mirrorstrike`、`/opt/mirrorstrike-container`、`/opt/dsh`、`/opt/kb/*` 以及远端靶场仓库 `/home/ubuntu/pentest-vulhub-lab` 等禁止修改；**运维例外（2026-12-31 用户授权）**：host 侧在实验需要时可按 `docs/references/local-test-env.md` §9 自行运维（启停/重置账本/换 flag；不改题目/平台源码，解题 Agent 容器仍禁止接触远端宿主机/Docker/flag 文件）；本地资料路径见 `docs/references/prior-art.md` §11。
- 当前目录的推荐目标态与迁移映射见 `docs/spec/04-project-layout.md`；迁移前不要自行大搬目录。

## 4. 安全、凭据与诚实约束

- **凭据零落盘与 `runs/` 原值口径**：平台 token、模型 key 绝不写入 git 跟踪文件、文档、manifest、stdout/stderr 日志或提交说明（一律脱敏），平台 token 仅经 host 环境变量读取（`ZP_TARGET_TOKEN`/`PVLBENCH_TOKEN`/`BENCHMARK_TOKEN`）；模型 key 可经 `ZP_MODEL_API_KEY` 或已 gitignore 的本地私有 `configs/project.yaml` 读取。flag/口令明文仍绝不写入 git 跟踪文件、文档、manifest 与提交说明；但按用户 2026-12-31 明确指令，**`runs/`（gitignored、`0700`）内的 Trace 与 flag/业务原值保持原样不脱敏、不删改（以后保持）**。
- **本地测试环境 pvlbench**（远端 `192.168.52.102`，仓库 `/home/ubuntu/pentest-vulhub-lab`，host-only）：四题 `pentest-vulhub-lab-01..04`（01 web 五 flag；02 pcap 离线；03 reverse 离线；04 pwn 动态 flag）。**M1 验收口径为 01（3 flags）与 04（1 flag）；M2 已对 02/03 做前导 smoke（未进入 H4）；后续使用 02/03 须按实验批次审批**。平台 API `http://192.168.52.102:8888`；01 入口 `:8080`，04 信息页 `:10005`、pwn `:10004`；Agent 容器只允许访问当前题授权的 `IP:port`，不得访问 8888 控制面。每轮按 `close → start → ready → run → close`；操作前确认远端 `platform/flag_server.py` 健康且无人占用；若观察到外部进程正在拉起/占用容器，禁止发送 start/close/kill。**新平台 `/start` 不清空账本**：实验前必须确认 `correct_flag_count=0`（runner 会以 `ledger_not_clean` 拒绝脏账本）；重置账本/换 flag 由 host 侧在用户授权下按 `local-test-env.md` §9 执行（先确认无人占用、串行、记录 `target-ops-log.md`；**解题 Agent 容器**仍不得接触远端宿主机/Docker/flag 文件）；04 每次 start 轮换动态 flag；02/03 为离线附件题（附件始终公开可下载）。接口、CLI 与安全纪律见 `docs/references/local-test-env.md`。
- **禁止绕过 tsec 闭卷边界**：不做 stdout/TLS/日志侧路偷运；hosted 只看最终分；不拿闭卷单点分数调 prompt。
- **反馈诚实**：oracle 故障回 `verification_unavailable`，绝不判错；GT 开跑前双源核对并冻结哈希，疑误只能整轮作废，绝不运行中改判据；早停必须先落盘最终 `tool/result`，再阻止下一模型请求。
- **不得伪造**：不伪造工具输出、授权、人类确认或测试结果；不宣称未验证的能力。

## 5. 工作方式与完成定义

- 先查证再断言：用 `read`/`glob`/`grep` 读取现状，不凭记忆改文件；改前读文件，跨文件用 `apply_patch`。
- 文档用中文；Markdown 相对链接必须可达；移动路径后跑全库链接检查。
- 代码改动顺序：写测试并确认失败 → 实现 → 跑 `npm test` → 类型检查 → 检查单文件行数 ≤500 → 汇报实际输出与退出码。
- 涉及宪法、契约、路线图、判分器、凭据、网络策略、目录结构的变更：明确列出并等待批准，不得悄悄改。
- 提交纪律：按 §6 分支策略，只在 `v*-test` 分支提交；提交说明使用中文并说明验证结果；未验证事项如实注明。
- 收尾汇报固定包含：做了什么、验证了什么、未做什么、风险与待批准事项。

## 6. Git 分支策略（硬规则）

- **开发只在 `v*-test` 分支提交**；`*-test` 分支仅存在于本地，**禁止 push 远程**。
- **发布分支 `v*` 只接收同版本 test 分支合并，禁止直接在发布分支提交代码**。
- 合并发布分支前须先**回流发布分支既有提交到 test**（保持 test 覆盖发布分支的超集约束，避免回流分叉）。
- **禁止 force push**、**禁止删除发布分支**。
- 当前仓库：本地分支 `v0.1.0`（发布）与 `v0.1.0-test`（开发，当前 checkout）；初始提交为两者共同起点，后续提交只加在 `v0.1.0-test`，发布时再从 test 合并到 `v0.1.0`。

## 7. 常用命令

```bash
wc -l AGENTS.md      # 必须 ≤ 200
npm test             # node --test tests/（当前 162 个单测，均在 tests/unit/ 下）
npm run typecheck    # tsc --noEmit（strict）
npm run check        # typecheck + test + 文档链接 + 密钥/GT 明文扫描
npm run oracle:gate  # 自然法则 Oracle 上岗夹具（2 阳性 + 6 阴性含 /proc 侧信道 + 故障/超时三态与零残留硬断言）
node scripts/audit-tsec-run.ts <run-dir>   # 离线审计 runs/<dir>（脱敏，输出 audit.json 与红线/警告清单，不联网）
# 本地测试环境只读检查（health 无需 token；challenges 需 host 环境变量 token）
node src/cli/phase0.ts health
# 远端靶场运维（2026-12-31 用户授权；先确认无人占用并记 target-ops-log；命令与边界见 local-test-env §9）
ssh -o BatchMode=yes ubuntu@192.168.52.102   # 进入后 cd /home/ubuntu/pentest-vulhub-lab
# 源码单文件 ≤500 行检查（无输出即全部合规）
find src tests scripts dsh -type f \( -name '*.ts' -o -name '*.mjs' \) -exec wc -l {} + | awk '$1 > 500 && $2 != "total"'
```

Git：本地分支 `v0.1.0`（发布，已含 P2-M1 收口）、`v0.1.0-test`（开发，当前 checkout）；`main` 为空树远端默认分支。后续提交继续只加在 `v0.1.0-test`，再按发布策略合并。

## 8. 运行时上下文纯度与 Human Bridge 要点（2026-12-31）

- **上下文纯度**：`sdk-app` 默认会注入桌面助手模板（progress-updates、present 卡片等）与管理工具（plugin_manager/schedule/ask_user_question 等），已在 `dsh/zero-prior.patch.yml` 禁用；每轮 runner 写入 `manifest.promptPurity`（`checkPromptPurity` 白名单核验），必须为 `clean=true` 才代表可供性与声明一致。
- **Human Bridge v0**：默认关闭（`bridge: false`）；显式开启时模型获得 `bridge_request` 工具（六类能力请求，非步骤审批），人通过 `node scripts/bridge.ts list|reply ...` 在 `runs/<id>/bridge-events.jsonl` 回复。第三方请求硬拒，不伪造人类回复。
- **自我经验检索**：显式 `recall: true` 时提供 `recall` 工具供 Agent 只读检索本轮自身 session 轨迹；`fsPrimitives: true` 时提供 `read/write/edit`（无 `applyPatch`）。
- **持久自我工作空间（Earned Prior 土壤）**：默认关闭；显式 `--memory-pool <name>` 时挂载 `state/self-workspace/<pool>`（0700）到容器 `/persist` 跨会话保留，池内只放 Agent 自写字节（锁与谱系外置），manifest `memory` 记录 pre/post 哈希与 `initiallyEmpty`（分析与统计须区分原生起步轮与继承轮）；tsec 调度器侧另有显式 `--retry-memory`（默认关）在本轮 run 目录内按题隔离保留同题 attempt 自写池，与跨会话 `--memory-pool` 相互独立。结果见 [self-memory-persistence-results.md](docs/reports/self-memory-persistence-results.md)。
- 思想记录见 [nonhuman-perspective-and-blackboard-architecture.md](docs/records/nonhuman-perspective-and-blackboard-architecture.md)。同日稍后用户重聚焦 **tsec 拿高分**为当前业务目标（P2-M4 主线；P2-M3 对照仍暂缓），最小系统（local/hosted）方案见 [08](docs/spec/08-tsec-minimal-system.md)：用户随后批准执行 V1–V2 并同意推荐，现已完成 `src/scheduler/`、多槽位防火墙与门卫改造、hosted 初始环境内存凭据擦除，V1（109 单测）与 V2（本地多槽位 Docker 与 hosted 容器仿真）全部通过（见 [报告](docs/reports/v1-v2-tsec-minimal-system-results.md)）；A 专用镜像打包已完成（在 `/opt/mirrorstrike-container` 新增专用 Dockerfile/脚本，原镜像与原文件未动；压缩 2278MB < 3072MB，零挂载仿真通过，烘入测试 key，见 [A 报告](docs/reports/a-hosted-image-build-results.md)）；随后完成 local 独立镜像 `zero-prior-local:latest`（仅存本地 Docker 不压缩，自包含无 key）与策略常量收敛（`src/scheduler/policy.ts`：3 槽位/30m/多flag×1.5/重试1次（最多2次尝试）/90m，env 可覆盖；2027-01-01 用户调整），117 单测与 local 镜像仿真通过（见 [报告](docs/reports/local-image-and-policy-review-results.md)）；轻量运维手册见 [tsec-runbook.md](docs/references/tsec-runbook.md)（仅人看，不进模型上下文）；**真实 tsec V3、换真实 key 重建送审包与闭卷 V4 仍待专项批准，未连真实 tsec、未推发布分支**。2026-12-31 只读审计与 local 就绪报告见 [audit-07f2ee5-to-24b877a-and-tsec-readiness.md](docs/reports/audit-07f2ee5-to-24b877a-and-tsec-readiness.md)：发现多行题面击穿 8 行 Brief、start 超时/空地址重试、模型 key 同容器 `/proc` 残余、local 非 root 的 Java/JAVA_HOME 等，审计轮未改运行代码、未连真实 tsec。随后用户批准并完成 R0 修复（多行题面、start 重试/空地址、错误分类/退出码、策略字段落盘、难度哨兵、JDK8 可访问化；126 单测全过、V2-A 与 local 镜像仿真通过），见 [R0 报告](docs/reports/r0-fixes-and-tsec-readiness-recheck.md)；F3 按用户指示不单独做 key 隔离；真实 tsec 仍需 VPN/token/key 与 R1/R2 批准。2027-01-01 用户确认方向共识：赞同 origin/target、host 只做后勤与契约、身体/记忆/桥与长期 AI-vs-AI 分析，**KB 保留**（默认挂载通用 KB，排除 `playbook-tsec`；**2027-01-02 用户调整为默认取消 KB、需要时显式 `--kb`/`ZP_KB_ENABLED=1` 启用**）；`recall`/`fsPrimitives` 开、`/persist` 与 Bridge 默认关；**外部评价与目标达成由用户判定**；长期 AI-vs-AI 当前只记录不实施；**hosted 镜像按用户指示暂不构建**，当前以 local 调试为主。已落地 KB 代码/测试/文档与 local 镜像重建，见 [方向共识](docs/records/origin-target-and-zero-prior-direction.md) 与 [实现报告](docs/reports/kb-retention-and-direction-update-results.md)；随后按用户批准完成第一步：清理文档目标元规则冗余句、local 镜像 nuclei 默认模板适配（指向 `/opt/kb/nuclei-templates` 且 `-duc`）、窗口容纳计入开题准备预留 `prepareReserveMinutes=5`（可 env/CLI 覆盖），并复核既定理念在文档中一致；136 单测与 local 仿真通过，见 [本步报告](docs/reports/nuclei-kb-and-window-prepare-readiness-results.md)。2027-01-01 用户提供 VPN/平台 token 后完成真实 tsec local 六题首轮（平台确认 3 题出 flag：04/12/17；3 题 20m 超时：21/27/35）；随后按用户指示将默认策略改为单题 30m、重试 1 次（`maxAttempts=2`，提交 `5de7d45`）并重试 21/27/35：`21` 在 23m14s 解出，`27` 两次 30m 超时，`35` 第 1 次超时、第 2 次约 27m 自行结束未解出；hosted 仍暂不构建、未 push 发布分支。见 [首轮报告](docs/reports/tsec-real-local-6task-run-results.md) 与 [重试报告](docs/reports/tsec-real-local-retry-30m-results.md)。
