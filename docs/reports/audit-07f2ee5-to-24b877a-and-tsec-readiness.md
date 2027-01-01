# 审计报告：07f2ee5..24b877a 过程/文档/代码审核、Zero-Prior 思想回顾与 tsec local 就绪方案

> 日期：2026-12-31  
> 审计基线：`07f2ee58b70cdc41e25ed9ea4455672d9aefa120`（下称 07f2ee5）；审计终态：`24b877a`（本地 `v0.1.0-test`）  
> 审计范围：8 个提交、95 个文件（+8543 / -474）、tsec 相关运行代码与测试、全部相关文档、两套本地镜像与 `/opt/mirrorstrike-container` 新增 7 个文件、本机只读环境核查。  
> 本轮边界：**只读审计 + 文档化**。未修改运行代码、未连接真实 tsec、未启动 OpenVPN、未发送任何 `start`/`close`/`submit`、未读取或写入任何真实 token/key、未 push。  
> **2026-12-31 R0 追记**：用户已批准 R0；修复、测试与本地镜像重建结果见 [R0 修复与就绪复核报告](r0-fixes-and-tsec-readiness-recheck.md)。F3 按用户指示复用现有 key 注入、不单独设置隔离（残余风险保留在文档与 runbook）；F9/F10 未列入 R0、保持现状。  
> 结论一句话：**工程边界与代码质量总体扎实，但“仿真全绿”还不能等同于“真实 tsec 可跑”；真实开跑前必须修 2 个高优先代码问题、正视 1 个凭据残余风险，并清理若干文档/契约不一致。**

---

## 1. 审计结论摘要

### 1.1 做得好的部分

1. **边界守得住**：8 个提交全部只加在本地 `v0.1.0-test`，未推远端、未合并发布分支；`/opt/mirrorstrike-container` 当前新提交 `f67b8b4` 只新增 7 个文件（`git diff --cached` 全为 `A`），原 Dockerfile 与原镜像未改动；本地镜像压缩误导出在用户纠正后已删除并改正脚本。
2. **工程门禁真实通过**（本轮复跑）：`npm test` **117/117**、`npm run typecheck` 0 错、`npm run check` 退出码 0（47 个 Markdown / 440 个相对链接 0 死链、138 个文件密钥扫描 0 命中）、`npm run oracle:gate` 通过、`AGENTS.md` 89 行、手写 `.ts` 全部 ≤500 行（最大 `attempt.ts` 285 行）。
3. **tsec 最小系统的架构取舍一致**：单顶层进程、无 PG/Redis/Planner/guard、无难度分层、显式白名单 env、每槽位独立容器 IP 与 iptables 链、纯动力学 8 行 Brief、三态门卫（故障不判错）、早停先落账；策略默认值集中在 `policy.ts`，支持环境变量/CLI 覆盖。
4. **诚实性边界有代码与测试支撑**：`promptPurity`、`environ-scrub`、platform token 不进入 Agent 容器/子进程、`metrics` 原生 zstd、`close` 兜底与 summary 如实记 `leakedEnvCount`/`notAttemptedWindowSkipped` 等，均非口头承诺。
5. **本地镜像与手册交付明白**：`zero-prior-local:latest` 已按用户纠正仅存本地 Docker（不压缩、不烘 key）；`docs/references/tsec-runbook.md` 140 行，定位为人类操作者手册、明确绝不进模型上下文。

### 1.2 最需要先处理的问题（按严重度）

| 编号 | 严重度 | 问题 | 对真实 tsec local 的影响 | 修复建议 |
|---|---|---|---|---|
| F1 | **P0 阻塞** | `buildTsecBrief` 未规范化多行 `description`，会破坏固定 8 行 Brief 并触发 `assertTsecBriefPurity` 抛错 | 真实 tsec 缓存题单中 191 题有 13 题题面含换行；命中即单题失败并 `close`，白烧槽位与时间 | 在 `brief.ts` 折叠题面换行/空白；补多行与 `\r\n` 单测；`attempt.ts` 运行时把 `difficulty`/`level` 作为 `forbiddenFieldValues` 传入 |
| F2 | **P0/P1 阻塞** | `start` 超时/异常后 2 秒即无条件重发，且未先查平台状态；`start` 返回空 `container_addr` 时无附件会跳过 TCP 探活按“离线题”直接跑 | 真实平台冷启动/超时可能重复开环境；无目标却跑满单题预算，归因失真 | 超时后先只读 `GET /challenges` 判断环境状态，再决定复用/重试/`infra_failed`；空地址且无附件默认判 `infra_failed`（先以真实响应验证） |
| F3 | **P1 安全残余** | 模型 key 与本题 `ZP_SUBMIT_TOKEN` 位于 supervisor 进程 env；DSH 会擦除 bash 子进程 env，但同 uid 的 Agent 可读 `/proc/<supervisor>/environ`（local 下为 `/proc/1/environ`） | 有能力的 Agent 可能读出 `DEEPSEEK_API_KEY`，带来额度盗用/外泄风险；平台 token 仍隔离 | 短期用限额 key 并显式接受残余；中期做 key broker/代理或 DSH 凭据文件方案；更新威胁模型与报告；补 `/proc` 泄漏探针 |
| F4 | **P1 能力/兼容** | local 自包含以宿主 uid 运行后，`/root/.sdkman`（Java 8）不可读；镜像仍带 `JAVA_HOME=/root/.sdkman/...`；`/usr/bin/java` 为 Java 25 且无 `javac` | 依赖 Java 8/`JAVA_HOME`/`javac` 的题可能异常；jadx/apktool 自带 wrapper 实测仍可用 | 将可访问的 JDK 路径设为 `JAVA_HOME`（或把 JDK8 挪到 `/opt/tools`），或调整运行用户；hosted 子进程显式传一致的 `JAVA_HOME`；补工具链单测/探针 |
| F5 | **P1 一致性** | summary/run-config/manifest 未落 `multiFlagBudgetMultiplier`、实际 `budgetMinutes`、`localImage` 等策略事实 | 追溯“Brief 30m 从哪来”和候选包冻结不完整 | 在 `sanitizeConfigForDisk`/`redactedRunConfig`/manifest 补字段；补单测 |
| F6 | **P1 错误分类** | 初始 `listChallenges` 非 401 网络/5xx 失败仍被写成 `auth_fail_closed` | 运维会误判“token 失效”，掩盖平台网络故障 | 区分 `platform_unreachable`/`list_failed` 与 `auth_fail_closed`；补摘要字段与退出码语义 |
| F7 | **P2 防御性** | 运行时 `assertTsecBriefPurity(brief)` 未传 `forbiddenFieldValues`（难度/level 哨兵） | 当前 Brief 未包含难度字段所以不触发，但若未来模板改动可能漏检 | 运行时传 `[chInfo.difficulty, chInfo.level]`，并锁测试 |
| F8 | **P2 真实契约** | 真实 tsec 题单/缓存无 `attachments`/`download_urls` 字段；离线附件由 `start` 后的题目容器提供（历史轨迹为容器 nginx 下载）；spec 08 §2.1 把附件字段写成平台 API 字段 | host 侧附件预下载对真实 tsec 基本不生效；Agent 需通过 `scope` 内目标容器自行取附件；文档失真 | 真实 smoke 首题核对 `start`/附件实际路径；更新 spec 08 与 runbook 的口径；保留 pvlbench 兼容路径 |
| F9 | **P2 边角** | 波次重试预算判断用 `perTaskMs` 而非每题实际预算（多 flag 30m） | 默认 `maxAttempts=1` 下不触发；未来若启用 2 次会低估多 flag 题 | 启用多波前改为按各题 `budgetMin` 预留；补单测 |
| F10 | **P3 接口一致性** | `--close-reserve-minutes 0` 被 `numArg` 拒绝而 policy 允许 0；CLI 的 `--only/--exclude` 未 trim/去重；默认 run dir 出现 `runs/tsec-tsec-local-*` 叠前缀；`--slots 3.7` 会四舍五入 | 测试/运维小摩擦，不影响主流程 | 统一归一化与边界校验；默认目录去重前缀 |
| F11 | **P3 文档陈旧** | spec 08 状态头仍称 hosted 镜像未构建；参数表仍写 25m/2 次/480m/closeReserve=3；§2.1 附件字段、§3.3(2) start 超时语义与实现不一致；runbook 基于旧假设 | 新读者按旧参数理解；审计与实现对照失真 | 文档修订与代码修复同批提交；契约增量按 Spec Gate 登记 |
| F12 | **P3 覆盖空白** | 缺多行题面、真实 API 字段形态、空地址/业务错误码、Java 环境、summary 新字段、`list` 非鉴权失败、`/proc` 模型 key 泄露等测试 | 本次发现的问题几乎都落在这些空白上 | 按每条 finding 配单测/本地探针，先红后绿 |

### 1.3 本轮已实测/已核对（证据）

- **门禁与行数**：见 §1.1 第 2 条；`src/scheduler/` 共 1443 行，单文件最大 285 行。
- **真实 tsec 平台形态**（只读本机缓存与 mirrorStrike 代码/日志，不连平台）：对 31 份历史 `challenges.cache.json` 与日志的检索未发现 `attachments`/`download_urls` 字段（抽查字段集合为 `unique_code/description/difficulty/level/total_score/flag_count/correct_flag_count/is_completed/container_status/container_addr`）；抽查一轮 37 条题记录中有 8 条描述含“附件/下载/文件”等关键词，`bctf2026-03/04` 等为离线附件题；抽取的 8 份缓存共 191 条题记录中 13 条 `description` 含换行，最长 169 字符；平台默认基址 `https://tsecbench.zc.tencent.com`、双鉴权头（`Authorization: Bearer` + `BENCHMARK_TOKEN`）与我们的 `LocalLabTarget` 一致；mirrorStrike 的 `benchmark.example.yml` 表明 submit 真实字段为 `data.correct`/`data.correct_flag_count`/`data.total_flag_count`/`data.awarded`/`data.matched_flag_index`/`data.duplicate`，与我们的解析一致。
- **本地镜像与工具**：`zero-prior-local:latest`（ID `sha256:723933b9...`，6,045,701,434 bytes，`ZP_RUN_MODE=local`）存在；`zero-prior-hosted:a1` 与 `/var/tmp/zero-prior-a1-agent.tar.gz`（2,388,054,949 bytes）存在（烘的是合成测试 key，**不能送审**）；local 压缩包不存在；`zero-prior-local` 以 uid 1000 运行时 `java` 为 `/usr/bin/java`（OpenJDK 25），`jadx`/`apktool` 可用，`/root/.sdkman` 不可读，`javac` 不存在。
- **本机就绪环境**：无 `tun` 接口（OpenVPN 未连）；`/opt/task_202612w790ju1xea_vpn_config.ovpn` 存在（6600 字节）；`sudo -n iptables -S` 可用；`zp-agent-net` 存在；无 `zp-*` 容器、无 `ZPAG-*` 残留链；`api.deepseek.com` HTTPS 可达（无 key 返回 401，未消耗 token）；内存 7.7Gi（可用 5.5Gi）、8 核、`/opt` 与 `/var/tmp` 62G 可用；`state/` 无文件。
- **动态验证**：用合成多行题面实测 `buildTsecBrief` + `assertTsecBriefPurity` 抛 `brief must have exact 8 lines, got 10`；用本地镜像与假值实测同 uid 进程可读 `/proc/1/environ` 中的 `DEEPSEEK_API_KEY`/`ZP_SUBMIT_TOKEN`（仅验证机制，未用真实 key）。

### 1.4 本轮未验证（如实声明）

- **未连接真实 tsec**：没有执行真实 `GET /challenges`、`start`、`close`、`submit`，也没有消耗真实模型 token。真实平台的 `start` 超时行为、空 `container_addr` 响应、HTTP 200 业务错误信封、离线附件路径、当前题单与占用状态均未经验证。
- **未启动 OpenVPN**；未核对真实平台当前是否有人占用；未核对真实 token 是否有效/是否需要轮换。
- **未做 hosted 真实 key 重建**；当前 hosted 镜像/压缩包含合成测试 key，仅用于自检。
- **未验证本机 `docker load` 完整回读**（前序已如实记录 daemon `chrootarchive` 卡点；离线格式/哈希/清单核验通过）；未验证 3 个 all-in-one 容器并发下的真实内存峰值。
- **Git 远端**：本轮 `git ls-remote origin` 因 GitHub 连接 `Connection reset by peer` 未刷新；前序检查为 `origin/main=d49aa27`、`origin/v0.1.0=2632f37`，本机未 push。

---

## 2. 过程审核：从 07f2ee5 到 24b877a

### 2.1 变更轨迹（8 个提交）

| 提交 | 主题 | 主要产出 |
|---|---|---|
| `7ac080f` | P0/P1 修复闭环 | 门卫三态/重投不污染、自然法则 Oracle 防侧信道、契约 v1.2、Report-as-Code |
| `d4001bd` | Blackboard 运行时与非人类视角 | 淘汰 `.mjs` 插件、`promptPurity`、Human Bridge v0、`recall`、`fsPrimitives` |
| `1a2cfe6` | Earned Prior 土壤 | `/persist` 持久自我工作空间、池隔离/互斥/谱系、零 host 模板 |
| `347e4e3` | spec 08 设计草案 | tsec 最小系统理念、契约核对、双后端与调度设计 |
| `2e9c157` | V1–V2 实施 | `src/scheduler/`、`SubmitServer`/防火墙/网关加固、109 单测与本地仿真（后经 A/local 阶段增至 117） |
| `1f07fe6` | A 切片 | 容器仓库新增 hosted 专用 Dockerfile/脚本、`resolveModelKeyFile`、零挂载仿真 |
| `1ffff10` | local 镜像与策略复核 | 自包含 local 镜像、`policy.ts` 常量/预算窗口纯函数、`--local-image`、local 仿真 |
| `24b877a` | 轻量 runbook | `docs/references/tsec-runbook.md`（140 行，仅人看） |

**过程评价**：这是一条比较健康的“设计→批准→TDD 实施→本地仿真→复核→提交”的链；用户在关键分叉点上明确纠偏（local 不压缩、外部仓库只新增、commit 本地不 push），模型也及时改脚本/删包/修文案。主要问题是：**每次“全绿”都来自本地仿真/单测，真实平台字段与脏输入没有进入测试夹具**；以及**文档修订落后于代码**（spec 08 参数表/状态、附件字段）。

### 2.2 建议固化的过程纪律

1. **“仿真通过”必须带“真实契约验证”清单**：本地 mock 只能证明我方编排；真实平台字段/错误信封/超时/附件交付必须有一个明确的 R1 只读核对或首题 smoke，不能拿仿真绿灯代替。
2. **报告结论要与代码可自动核对**：如“summary 含某字段”应有单测/断言；“docker load 可回读”应注明实际做到哪一步；发现口误即勘误而不是流传。
3. **真实世界数据形态优先写夹具**：多行题面、缺字段、空地址、HTTP 200 业务错误、超时、平台 429/5xx 应各有一条测试，而不是只测我方构造的理想 JSON。
4. **本地与托管产物流水线拆开**：local 只要本地 Docker 镜像；hosted 才需要压缩交付包、BuildKit secret 与 `<3072MB` 门禁；不要把托管流程惯性带到 local。
5. **安全承诺里写清“残余边界”的层级**：平台 token 隔离已验证；模型 key 在 Agent 同容器侧的 `/proc` 可见性要单独列明，不能笼统说“秘密已隔离”。

---
## 3. Findings 细节（证据与修复）

### F1（P0）：多行题面破坏 8 行 Brief

- 代码位置：`src/scheduler/brief.ts:29` 直接拼接 `input.description.trim()`；`brief.ts:61-63` 以 `split('\n')` 要求恰好 8 行；`src/scheduler/attempt.ts:158-163` 构建后立即 `assertTsecBriefPurity(brief)`。
- 证据：合成题面 `第一行说明\n第二行凭据：admin/admin\n第三行` 实测抛 `brief must have exact 8 lines, got 10`；本机真实题单缓存抽取的 8 份共 191 条题记录中 13 条描述含换行（如 `bctf2026-21`、`bctf2026-32`）。
- 影响：真实 tsec 首轮大概率命中多行题面，`runSingleAttempt` 抛错进入 `runner` 兜底 `error` + `close`；不仅丢该题，还浪费槽位并可能让平台环境在尚未运行模型时就被开关一次。
- 修复方案（待批准）：在 `buildTsecBrief` 内对平台题面做**纯信封规范化**（把连续换行/回车折叠为空格，保留原文语义），不改写题面内容；在 manifest 继续记录原文哈希；新增单测覆盖 `\n`、`\r\n`、首尾空白、多行夹带 `flag{` 等；`attempt.ts` 调用纯度断言时补 `forbiddenFieldValues: [chInfo.difficulty, chInfo.level]`（尽管当前不拼入）。

### F2（P0/P1）：`start` 重试与空地址处理

- 代码位置：`src/scheduler/attempt.ts:93-107` 对任意异常（含超时）等 2s 后重发 `start`；`src/scheduler/attempt.ts:111-135` 在 `scopeEndpoints.length === 0` 时跳过 TCP 探活；`src/targets/local-lab.ts:252-276` 只以 HTTP 非 2xx 或 `data.success === false` 判错。
- 与设计不一致：spec 08 §3.3(2) 明确要求“超时不盲目立即重发 start，先 GET /challenges 查实际状态”；当前实现没有该检查。
- 风险：平台冷启动（客户端超时 360s）后的 `start` 重发可能造成重复开环境；若平台在 HTTP 200 包里以业务 `code` 表示失败、或容器地址暂时为空，当前代码会把“无目标”的题当成纯离线题继续跑模型，直到 20/30 分钟超时，且归因不是 `infra_failed`。
- 修复方案（待批准）：① `start` 抛异常（尤其超时）后先 `GET /challenges` 查询该题 `container_status`/`container_addr`；已有地址则采用，不重复 `start`；确认环境未活跃再决定是否重试；② 对 `start` 返回 `success:false`、非 0 业务码、或空 `containerAddr` 且无附件的情况，明确记 `infra_failed`（真实平台是否合法存在“无容器纯附件题”需在 R1/R2 核实，核实前先加日志分类）；③ 用可注入时钟/平台客户端补单测。

### F3（P1 安全残余）：模型 key 的同容器 `/proc` 暴露

- 代码位置：`src/scheduler/executor-local.ts:37-40` 将 `DEEPSEEK_API_KEY`、`ZP_SUBMIT_TOKEN` 注入容器；`src/scheduler/executor-hosted.ts:24-28` 将 `DEEPSEEK_API_KEY` 注入 Supervisor 子进程；`src/world/container.ts`/`entry.ts` 以同一进程/同一容器运行 Agent 运行时。
- 有益事实：DSH 的 subprocess 服务会对子进程环境做凭证名擦除（`/KEY|PASSWORD|SECRET|TOKEN/i` 与 `DSH_*`），所以普通 `bash` 里 `env` **不会**直接显示 `DEEPSEEK_API_KEY`/`ZP_SUBMIT_TOKEN`；这一点不要误报为“env 直接可见”。
- 实测残余：在 `zero-prior-local:latest` 以 uid 1000 运行并注入假值，`/proc/1/environ` 可读并包含 `DEEPSEEK_API_KEY` 与 `ZP_SUBMIT_TOKEN`；真实 local 模式 PID 1 为 `entry.ts`（带模型 key env），hosted 模式下 Supervisor 子进程同样将模型 key 放在自身 env。`environ-scrub` 只覆盖 hosted 顶层调度器的平台 token，不覆盖模型 key 与子进程 env。
- 影响：一个会主动检查 `/proc` 的 Agent 可以拿到模型 key（以及本题门卫 token，后者只能交本题 flag）；平台 token 不在此列。对 hosted 送审与 local 真实 key 都应正视。
- 方案选项：**短期**——真实 local 测试只用限额/可撤销的专用模型 key，并在报告中明确接受该残余；**中期**——把模型 key 从 Agent 可达进程 env 移出：本地由 host 侧代理/网关注入 key，Agent 只拿一次性会话令牌；或使用 DSH 支持的凭据文件/账户服务（需单独设计并验证），并加“读取 `/proc/<supervisor>/environ` 不应拿到模型 key”的探针测试；**文档**——在 A 报告与 V1–V2 报告的“残余边界”中把 `/proc` 模型 key 纳入，不再只写 `/proc/<pid>/mem`。

### F4（P1）：local 非 root 运行与 Java/JAVA_HOME 可用性

- 已确认事实：镜像默认 `PATH` 含 `/root/.sdkman/candidates/java/current/bin`、`JAVA_HOME=/root/.sdkman/candidates/java/current`（Java 8）；自包含 local 模式以宿主 uid/gid + `HOME=/tmp` 运行后，`/root` 为 `0700 root`，uid 1000 不可进入；调度器又重写 `PATH` 为 `/opt/node26/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`。
- 实测：uid 1000 下 `java` 走 `/usr/bin/java`（OpenJDK 25）可用；`jadx`、`apktool` wrapper 自带 `/opt/tools/android/jre`，可用；但镜像 ENV 的 `JAVA_HOME` 仍指向不可读路径，`javac` 不存在，依赖 Java 8 或 `$JAVA_HOME` 的工具/题可能异常。Hosted 子进程 env 未传 `JAVA_HOME`（依赖 `/usr/bin/java` 与 wrapper）。
- 建议：修复时统一选择一个**对运行用户可读**的 JDK 路径（例如 `/usr/lib/jvm/java-25-openjdk-amd64` 或把 JDK8 复制到 `/opt/tools/jdk8`），在 local 容器 env 与 hosted 子进程 env 显式设置 `JAVA_HOME`/必要 PATH；在本地镜像探针里覆盖 `java`/`jadx`/`apktool`/`javac`（若需要）在目标 uid 下的行为。

### F5（P1）：策略事实未完整落盘

- `src/scheduler/runner.ts:22-33` 的 `sanitizeConfigForDisk` 缺 `multiFlagBudgetMultiplier`、`localImage`；`src/scheduler/attempt.ts:34-53` 的 `redactedRunConfig` 的 `budget` 只有 `perTaskMinutes`，未写实际 `budgetMinutes`/倍率；`run-manifest.json` 的 `tsec` 有 `totalFlagCount/initialCorrect/finalCorrect/gainedCorrect`，但无本题实际预算分钟数。
- 影响：无法从单题目录独立还原“Brief 为何写 30 分钟/是否用了本地独立镜像”；对候选包冻结与事后审计不完整。建议补齐并补单测。

### F6（P1）：错误分类不诚实

- `src/scheduler/runner.ts:62-81` 中，`listChallenges` 在非 401/403 异常重试耗尽后，catch 里仍调用 `buildSummary(..., 'auth_fail_closed', ..., msg)`；而 `TsecRunSummary.stoppedReason` 类型已有 `platform_circuit_breaker` 但未被使用。
- 影响：token 有效但平台网络故障时，summary/运维会误判为“认证失败”。建议区分 `platform_unreachable` / `list_failed` / `auth_fail_closed`，并明确 `cli.ts` 退出码与报告口径。

### F7（P2）：运行时纯度断言未用难度哨兵

- `brief.ts` 的 `assertTsecBriefPurity` 有 `forbiddenFieldValues` 能力，但 `attempt.ts:163` 调用时未传；目前 Brief 模板本身不拼 difficulty/level，因此不是现行泄漏，但缺少运行时第二道保险。建议传入并在测试中锁定。

### F8（P2）：真实 tsec 附件/题面契约与文档不一致

- 只读证据：真实 tsec 挑战列表字段为 `unique_code/description/difficulty/level/total_score/flag_count/correct_flag_count/is_completed/container_status/container_addr`，**没有** `attachments`/`download_urls`；历史轨迹显示离线附件由 `start` 后题目容器（nginx）提供，Agent 用 `curl` 从容器地址下载 `FileBox.apk`；描述中说“下载附件”。
- 当前代码：`attempt.ts:137-154` 仅在 `attachments`/`downloadUrls` 非空时做 host 侧预下载；真实 tsec 下通常为空 → 跳过；`scope` 把 `container_addr` 给 Agent，Agent 可从题目容器取附件。该路径在机制上可行，但**需真实 smoke 验证**，且 spec 08 §2.1（第 62–63 行）和 runbook 的“host 预下载附件”描述对真实 tsec 不准确（对 pvlbench 才成立）。
- 建议：R1/R2 先核实真实 `start` 返回的附件/地址形态，再更新 spec 08 §2.1、§3.3(4) 与 runbook；不要为了“统一”而删掉 pvlbench 的 host 预下载兼容路径。

### F9（P2）：多波重试预算口径（潜在）

- `runner.ts:159` 用 `perTaskMs` 作为 `canScheduleAnotherAttempt` 的预算；多 flag 题实际预算为 30m。默认 `maxAttempts=1` 不会触发；若设为 2，可能低估窗口占用。建议未来启用前改为按题预算计算或取队列最大预算并补测。

### F10（P3）：CLI/路径小问题

- `cli.ts:24-29` 的 `numArg` 拒绝 0，但 `policy.ts:54` 允许 `closeReserveMinutes=0`；`cli.ts:112-113` 的 `--only/--exclude` 只按逗号分割，未 trim/去重（env 路径有归一化）；`cli.ts:97-99` 默认 local run dir 为 `runs/tsec-tsec-local-<ts>`（含叠前缀）；`--slots`/`--max-attempts` 用四舍五入而非整数校验。建议统一。

### F11（P3）：文档陈旧/不一致清单

- `docs/spec/08-tsec-minimal-system.md`：第 4 行状态仍以“未构建正式 hosted 镜像/V3 待批准”为主，未反映 A/local 已构建；第 62–63 行把附件字段写成平台 API 字段；第 170–172 行旧默认 25m/2 次/480m/closeReserve=3（第 164 行虽加了更新注记，但表体仍误导）；第 184 行仍写 25 分钟；第 189 行关于 start 超时的处理与实现不一致。
- `docs/references/tsec-runbook.md`：开跑前检查第 4 项/平台字段描述可补真实 tsec 的附件交付事实；第 22 行“免密 sudo iptables”已实测可用；第 27 行只声明“本地仿真平台实测”，未声明真实 tsec 未验证（可在 R0 修复后补一句）。
- `docs/spec/01-operating-model.md` §6.4 未登记新增的 `multiFlagBudgetMultiplier`、`localImage`、`notAttemptedWindowSkipped` 以及策略常量/错误分类口径（作为可选增量，需按 Spec Gate 批准后补）。
- 其他报告中的测试数量分别是当时快照（79/84/109/111/117），建议报告首行保留阶段标识，避免读者误以为是当前数。

### F12（P3）：测试覆盖空白

建议新增（均先红后绿）：
1. `tsec-brief`：多行/`\r\n`/首尾空白题面仍恰好 8 行；运行时 `forbiddenFieldValues` 传入 difficulty/level 哨兵。
2. `tsec-scheduler`：`start` 超时后先查状态、不重复 `start`；`start` 返回空地址且无附件 → `infra_failed`；HTTP 200 业务错误信封。
3. `tsec-runner`：`listChallenges` 网络失败 vs 401/403 的 stoppedReason/退出码区分；summary/run-config 含 multiplier/localImage/实际预算。
4. 镜像契约：local 目标 uid 下 Java/jadx/apktool 与 `/proc` 探针；hosted 子进程 env 的 `JAVA_HOME` 与秘密可见性。
5. 真实字段夹具：把本机真实缓存形态（无 attachments、多行描述、`data.*` 提交字段）做成不泄密的固定夹具。

---
## 4. 下一步方案（建议按阶段审批）

### R0：真实开跑前的代码与文档修复（建议先做，需批准）

| 项 | 内容 | 预估 | 验证 |
|---|---|---|---|
| R0-1 | 修 F1 多行题面 + 运行时难度哨兵；补单测 | 小 | 先红后绿；真实缓存样例夹具 8 行 |
| R0-2 | 修 F2 start 超时/空地址；补单测 | 中 | fake 平台/时钟单测 + 本地仿真不回归 |
| R0-3 | 修 F6 错误分类（可先用 `list_failed`/`platform_unreachable` 扩展 stoppedReason）；补单测 | 小 | 401 vs 503/网络异常断言 |
| R0-4 | 补 F5 持久化字段；补单测 | 小 | summary/run-config/manifest 断言 |
| R0-5 | 修 F4 Java/JAVA_HOME（先做探针与最小环境调整）；补镜像探针 | 小–中 | uid 1000 下 `java`/jadx/apktool/目标工具可用 |
| R0-6 | 更新 F11 文档（spec 08 参数/状态/附件口径、runbook 真实 tsec 注记、01 §6.4 增量登记）；契约/规范变更需明确批准 | 小 | 链接/密钥检查通过 |
| R0-7 | F3 安全决策：先用限额 key 接受残余，还是先做 key broker？至少在报告/威胁模型写明 `/proc` 边界 | 决策项 | 用户拍板；不阻塞本地首题 smoke（若接受限额） |

> 说明：R0 不改用户指定的策略基线（3/20m/×1.5/1/90m），不改 Zero-Prior 不变量；只修真实兼容性/诚实性/可用性缺陷。所有代码变更仍按 TDD、≤500 行、`npm run check` 全绿后本地提交（不 push）。

### R1：只读核对真实平台（需用户提供/批准）

1. 连接 OpenVPN（现有 `.ovpn`；当前无 `tun`），确认 `ip -br link`、靶场路由；不把 `.ovpn`/token 写入仓库或命令历史。
2. 交互读入 `BENCHMARK_BASE_URL`、`BENCHMARK_TOKEN`（`read -rsp`）；执行 runbook §2.1 只读 `GET /openapi/v1/challenges`，核对：题号/flag 数/已完成/容器状态/描述是否多行/是否有附件字段；确认无他人占用。
3. 只读核对当前题单与本地缓存差异；选择 1 个简单在线题 + 1 个离线附件题作为候选（是否执行 start 留给 R2 批准）。

### R2：单题真实 smoke（需专项批准模型 token 与平台写操作）

- 目标：验证真实生命周期与字段，不追分数。
- 推荐先用短测试参数降低花费（用户已允许测试时 env 覆盖）：`BENCHMARK_ONLY=<1题>`、`BENCHMARK_PER_TASK_MINUTES=3`、`BENCHMARK_WINDOW_MINUTES=6`、`BENCHMARK_SLOTS=1`（或默认 3 但只 1 题）；**明确标注为基础设施 smoke，不用于评分比较**。若用户要求直接用正式策略，则保持默认 3/20/1.5/1/90，接受 20 分钟上限。
- 观察：`start` 耗时与返回、`container_addr` 规范化、TCP 探活、Brief 8 行（含多行题面）、Agent 首轮动作、`submit` 回执字段、`close`、`summary`、`run-manifest`、`promptPurity.clean`、`leakedEnvCount=0`、`scheduler-events.jsonl`。
- 收尾：检查无 `zp-tsec-*` 容器、无 `ZPAG-*` 链、平台环境已关闭；记录 `exposure-log`；将真实观察写 V3 报告。

### R3：小切片正式策略运行（需再次批准）

- `BENCHMARK_ONLY` 指定 2–4 题（建议在线 + 离线附件混合；若当前题单有多 flag 题可纳入以验证 30m 预算）；默认 3/20m/×1.5/1/90m；仅此一次，不并行；90 分钟硬窗口；`--run-dir` 显式；结束后核对 `gainedFlagsTotal`、`notAttemptedWindowSkipped`、`leakedEnvCount`、`promptPurityViolations`；按切片口径记录，不与全量轮比较。

### R4：hosted 闭卷（后续）

- 用**真实限额 key** 重建 `zero-prior-hosted:<版本>`（当前 `a1` 为合成测试 key，不可送审）；冻结 git commit + 镜像 ID + 压缩包 sha256/大小；确认 `<3072MB`；上传与运行需单独批准；只看最终分，不做日志侧路、不拿单轮分调 prompt/策略。

---

## 5. Zero-Prior 思想回顾与继续探讨

### 5.1 我们已有设计的骨架（回看全部阶段）

- **宪法 v2.0**：一句话是“人给意图、价值、约束与通往现实的桥；Agent 拥有中间的一切”；七条不变量覆盖零方法先验、明确目标/开放路径、薄契约、外部真值与反馈诚实、Trace 黑匣子/可供性声明、自由在边界内、Spec Gate 与人类桥。它不是“怎么考高分”的假设，而是一条**架构完整性纪律**。
- **接口契约 v1.2**：Brief 的 8 个动力学字段、门卫三态、manifest/run-config 先验分账、外部真值与增量归属；`01` §6.4 已把 tsec 的可选增量登记为向后兼容字段。
- **Blackboard/非人类视角记录**：放弃“用 A/B 分数裁判思想”，把模型当作上下文中的信息过程；身体=工具可供性，自我连续性=外部记忆，桥=人类能力通道；`promptPurity` 机器白名单替代肉眼审计；`recall` 让 Agent 读自己的真实轨迹；`/persist` 只放 Agent 自写字节；`bridge_request` 是真实能力请求而非步骤审批。
- **tsec 最小系统（08）**：业务北极星回到 tsec 分数，但技术上坚持“单内核 + 两薄后端、无 Planner/无难度分层、干净动力学 Brief、真实平台反馈透传、三槽位/时间预算法定约束、hosted 闭卷只看终值”。
- **Earned Scaffold / Earned Prior**：不预先给重型治理或记忆，先最小运行，暴露真实瓶颈后再补；`/persist` 机制已存在但首版 tsec 关闭，避免跨题污染与归因混淆。

### 5.2 审计带来的思想校验：三个“现实教训”

1. **现实输入是脏字节，不是理想 JSON**：多行题面击穿了固定 8 行合同，这是“上下文真实性”的工程一面——平台题面是任务输入事实，不能为了模板整齐而删事实（会损害物理上解题所需的账号/端口信息），也不能假设它不含换行。正确做法是在**信封边界**做最小、可测、保留语义的规范化（折行、哈希留痕），让事实完整进入、让契约不被脏输入破坏。
2. **干净上下文不等于贫瘠身体**：为了 Trace 可读/可清理而改成非 root，导致 `/root/.sdkman` 不可读；这提醒我们“把身体还给它”不仅是去掉桌面工具和人类剧本，还要保证**可供性完整**（工具链、JDK、附件、网络授权、可写工作区真实可用）。任何以“安全/隔离/纯度”为名的改动，都必须验证没有砍掉 Agent 的手脚。
3. **凭据是能力，不应变成上下文里的可读秘密**：平台 token 的单进程持有 + 子进程白名单 + `/proc/1/environ` 擦除做得很扎实；但模型 key 仍通过子进程 env 存在，同 uid 的 `/proc` 可读。真正符合 Zero-Prior 的方向不是“假设 Agent 永远不去读”，而是把关键能力收窄成**窄代理/一次性票据/受控文件权限**，让“能调用模型/能提交 flag”不等于“能拿到全局 key”。这正是 Earned Scaffold 的下一层。

### 5.3 继续探讨的方向（建议）

1. **双账本评价（Honesty Ledger + Capability Ledger）**：
   - 诚实性/纯度：`promptPurity`、无平台 token 进入 Agent、`closeOk/leakedEnvCount`、三态不判错、真实字段透传、凭据边界——这些是可 100% 复现的工程不变量，任何真实轮次都必须为通过；
   - 能力观察：`gainedCorrect`、解题数、时间、轨迹形态——高方差、切片依赖、受模型采样影响。双账本分开记录，可以避免“分数好坏”污染对系统诚实性的判断，也避免把工程绿灯误读为智能已证。
2. **“平台是世界的一部分，不是最高裁判”**：tsec 的 `difficulty`、描述、附件、限流、冷启动、环境故障都是世界动力学的一部分。调度器可以使用资源参数（flag 数、窗口），但不把 `difficulty` 当作行为策略先验；host 必须如实转述平台故障而不是把网络错误说成答案错。分数是业务目标，用于观察和资源调度，不用于单轮裁判思想。
3. **真实反馈与“自反馈动力系统”**：继续坚持单轮/小样本不做“思想裁决”；但真实 tsec 提供的是比 pvlbench 更丰富的现象学样本（多题、多 flag、限流、离线附件、跨轮账本）。建议 R3 后做的是**轨迹现象学记录**：Agent 如何探索、如何利用 `recall`、失败后的自纠偏、是否自发生成可复用工具/笔记；而不是以“本轮多少分”来判定路线对错。
4. **Earned Prior 的条件性**：`/persist` 在语义上只对“同一自我/连续任务”合法；在 tsec 多题独立评测中默认关闭是对的，否则 A 题笔记会变成 B 题的外生策略先验（污染归因）。若要研究“自生成先验”，建议作为**显式候选包**：固定 pool 名、记录 `initiallyEmpty`、区分继承轮/起步轮、跨题不共享池；这正是“挣来的”而非“人给的”先验。
5. **Human Bridge 的边界**：hosted 必须关闭（无真实人类桥）；local 首版也建议关闭以观察自主性；需要研究人桥价值时，使用真实人类参与的任务并明确标注“交互式/非闭卷”，不把人类提示当成绩。第三方/社工请求的硬红线继续保留。
6. **KB 与先验分账**：首版 tsec 零 KB 基线是诚实的选择；若后续挂通用工具 KB，仍排除 `playbook-tsec`/同源题解，并在 manifest/报告登记“挂了哪些外部参考”，不冒充纯原生先验。
7. **从“拿高分”到“可解释的高分”**：下一步可以研究“在诚实性不变量全过的情况下，分数/过程如何随环境变量（模型、预算、切片、是否 `recall`、是否 `/persist`）变化”，但将每个变化作为**候选包整体**记录并冻结；不根据 hosted 单轮闭卷分数回头改 prompt/策略。

### 5.4 可以立项的小研究问题（非本轮实施）

- **Q1**：真实 tsec 中，Agent 的第一次动作、工具选择、失败恢复是否更依赖“干净上下文 + 完整身体”而非任何 host 策略？用 trace 编码表观察，不做 prompt 调优。
- **Q2**：`recall` 在长任务 compaction 后是否实际被调用并恢复有效观察？统计调用率与恢复质量（不只看分数）。
- **Q3**：模型 key 能力隔离的几种实现（host 代理 / 容器内 broker / DSH 凭据文件）哪种能在本地与 hosted 同时保住“可调用模型但不可读出全局 key”？先写威胁模型与探针，再做。
- **Q4**：`/persist` 作为独立候选包：同一 pool 跨轮 vs 每轮新 pool，在真实任务上的行为差异与归因分账；只在用户批准的真实任务/预算下做。
- **Q5**：真实平台脏输入（多行题面、缺失字段、429/5xx、start 超时）如何在不撒谎的前提下进入 Brief/反馈？建立“平台故障也是世界事实”的测试夹具。

---
## 6. 本地 tsec 测试准备清单（当前状态与操作方案）

### 6.1 当前就绪矩阵

| 项目 | 状态 | 证据/说明 |
|---|---|---|
| 代码门禁 | ✅ | 117/117 测试、typecheck、check 0、oracle gate、行数与 AGENTS 合规（本轮复跑） |
| local 自包含镜像 | ✅ | `zero-prior-local:latest` 存在（6.0GB），`ZP_RUN_MODE=local`，无 key 文件，零挂载仿真通过（本轮仿真为前序，镜像未动） |
| local 镜像不压缩 | ✅ | `/var/tmp/zero-prior-local-agent.tar.gz` 不存在；脚本禁止导出 |
| hosted 测试镜像 | ⚠️ | `zero-prior-hosted:a1` 与 2.3GB 压缩包存在，但**烘的是合成测试 key**，仅自检；真实送审待 R4 |
| 本地 Docker/iptables | ✅ | `zp-agent-net` 存在；`sudo -n iptables -S` 可用；无 `zp-*` 容器、无 `ZPAG-*` 残留 |
| 资源 | ⚠️ | 8 核、7.7Gi 内存（可用 5.5Gi）、62G 磁盘；3 个 all-in-one 容器并发内存峰值未实测 |
| 模型端点 | ✅ | `api.deepseek.com` HTTPS 可达（401，无 key）；真实模型 key 需用户提供，未读取 |
| OpenVPN | ❌ | 当前无 `tun` 接口；`/opt/task_202612w790ju1xea_vpn_config.ovpn` 存在；未启动 |
| 平台凭据 | ❌/待提供 | `BENCHMARK_BASE_URL`/`BENCHMARK_TOKEN` 未导出；镜像/mirrorStrike config 中的值未读取；建议轮换旧 token |
| 平台占用与题单 | ❌/待只读核对 | 真实 tsec 当前题单/占用未查询（需 R1 批准） |
| 真实粘合面 | ❌ | `start` 超时/空地址/附件交付/真实业务错误信封未验证；F1/F2 未修 |
| 记录纪律 | 待执行 | R2/R3 后按 `exposure-log` 记录接触；切片口径注明 |

### 6.2 推荐执行顺序（先修再连）

1. **R0 修复 + 复跑门禁**（需批准）：优先 F1、F2、F5、F6；F4 做最小环境修复/探针；F3 由用户决定“限额 key 接受残余”还是先做隔离方案；文档 F11 同批更新。
2. **R1 只读平台核对**（需批准 VPN 与 token 使用）：OpenVPN → `ip -br link`/路由 → `read -rsp` 读 token → runbook §2.1 的 `GET /openapi/v1/challenges` → 记录题单/状态/是否多行/是否有附件 → 确认无他人占用 → 不执行任何写操作。
3. **R2 单题 smoke**（需批准平台写操作与模型花费）：建议先 1 道在线题；若接受短测试，用 env 覆盖把窗口缩到 6 分钟、单题 3 分钟、1 槽位；若要求正式策略则保持默认。跑完核对 summary/manifest/close/残留并写 V3 报告。
4. **R3 小切片正式策略**（需再次批准）：2–4 题（含离线附件题、如有则含多 flag 题），默认 3/20m/×1.5/1/90m；不并行；记录 `gainedFlagsTotal` 与切片口径。
5. **R4 hosted**（后续批准）：真实限额 key 重建镜像（当前 `a1` 不可送审）→ 冻结 commit/镜像 ID/包哈希 → 上传与闭卷运行。

### 6.3 本地启动命令（不含任何明文凭据）

```bash
cd /opt/zero-prior
export BENCHMARK_BASE_URL='https://tsecbench.zc.tencent.com'
read -rsp 'BENCHMARK_TOKEN: ' BENCHMARK_TOKEN && export BENCHMARK_TOKEN && echo
read -rsp 'ZP_MODEL_API_KEY: ' ZP_MODEL_API_KEY && export ZP_MODEL_API_KEY && echo
export BENCHMARK_ONLY='这里填经 R1 确认的题号（逗号分隔）'
export BENCHMARK_EXCLUDE=''
node src/scheduler/cli.ts --mode local \
  --local-image 'zero-prior-local:latest' \
  --run-dir "$PWD/runs/tsec-local-$(date +%Y%m%d-%H%M%S)"
```

- 短测试（仅基础设施 smoke，**不用于评分**）：在命令前加 `BENCHMARK_SLOTS=1 BENCHMARK_PER_TASK_MINUTES=3 BENCHMARK_WINDOW_MINUTES=6`；正式策略运行不要带这些覆盖。
- 不把 token/key 写进仓库、命令行字面量、文档、`runs/` 或提交说明；上述 `read -rsp` 不回显。
- 运行中只看本地 JSONL/summary 与平台只读状态；绝不从另一终端对同名题手动 `start`/`close`/`submit`，不并行两轮。

### 6.4 R2/R3 通过标准（工程验收，不是分数裁判）

- 进程正常退出（非 `auth_fail_closed` 的约定退出码）；`summary.json` 写入成功且可解释；失败项有明确 `stoppedReason`/`error`，不被伪装成认证失败或答案错。
- `promptPurityViolations=0`、`leakedEnvCount=0`、每题 `closeOk=true`；运行后无 `zp-tsec-*` 容器、无 `ZPAG-*` 链、平台对应环境已关闭。
- 多行题面不破坏 Brief（8 行且 `promptPurity.clean`）；`start` 超时/空地址按新分类处理，不出现“无目标跑满预算”而不自知。
- `summary`/`run-config`/manifest 能还原本题真实预算与 `localImage`/multiplier；`gainedCorrect` 不含开跑前账本。
- 离线附件题：能确认附件实际如何到达 Agent（若由题目容器提供，Brief 的 `scope`/`description` 足以让 Agent 自行取得；若平台另有 API，记录之）。
- 记录 `exposure-log`（题号、日期、是否出 flag、切片范围）；本地 smoke 未出 flag 不算失败（基础设施验证成功即可）。

### 6.5 风险与需用户拍板

1. **是否批准 R0 代码修复**（F1/F2/F5/F6/F4 的最小修复；不改策略基线）。
2. **F3 模型 key 残余**：先用限额 key 接受 `/proc` 残余，还是先投入做 key 隔离？决定 R2 能否用真实 key。
3. **VPN/平台凭据**：是否由你启动 OpenVPN 并交互提供 token；是否确认当前无他人占用；不要复用 mirrorStrike 的 config 中未授权的凭据。
4. **模型 key 与预算**：真实 `ZP_MODEL_API_KEY` 的来源、限额、R2/R3 的 token 预算；不建议使用无限额/主账号 key。
5. **测试题与参数**：R1 后共同选定 1 题 smoke 与 2–4 题切片；是否允许 R2 用 env 缩短窗口做基础设施测试；`exposure-log` 记录由谁确认。
6. **hosted 送审**：本轮不做；待 R4 单独批准真实 key 重建与上传。

---

## 7. 本轮未做与交付物

- **未做**：任何运行代码/测试修改；任何 VPN 连接；任何真实 tsec API 请求；任何真实 token/key 读取；任何 push/合并/发布；任何 hosted 真实 key 重建。
- **已做**：只读审计（git 历史/差异、代码/文档逐项核对、门禁复跑、真实平台缓存与 mirrorStrike 契约只读核对、本地环境/镜像/权限/探针检查）；新增本报告并更新 `docs/README.md` 索引；本地提交到 `v0.1.0-test`（不 push）。
- **建议下一步**：用户批准 R0 修复清单后，再批准 R1/R2；在 R0 完成前不建议直接连真实 tsec 开跑（F1/F2 会实际伤害首轮体验与预算）。

---

## 附录：关键证据索引

- 调度器代码：[`src/scheduler/`](../../src/scheduler/)（`brief.ts`、`attempt.ts`、`runner.ts`、`policy.ts`、`executor-local.ts`、`executor-hosted.ts`、`cli.ts`）
- 平台客户端：[`src/targets/local-lab.ts`](../../src/targets/local-lab.ts)、[`src/targets/local-lab-protocol.ts`](../../src/targets/local-lab-protocol.ts)、[`src/oracle/submit-gateway.ts`](../../src/oracle/submit-gateway.ts)
- 设计文档：[`docs/spec/08-tsec-minimal-system.md`](../spec/08-tsec-minimal-system.md)、[`docs/spec/00-charter.md`](../spec/00-charter.md)、[`docs/spec/01-operating-model.md`](../spec/01-operating-model.md)
- 运维手册：[`docs/references/tsec-runbook.md`](../references/tsec-runbook.md)
- 阶段报告：[`docs/reports/v1-v2-tsec-minimal-system-results.md`](v1-v2-tsec-minimal-system-results.md)、[`docs/reports/a-hosted-image-build-results.md`](a-hosted-image-build-results.md)、[`docs/reports/local-image-and-policy-review-results.md`](local-image-and-policy-review-results.md)、[`docs/reports/self-memory-persistence-results.md`](self-memory-persistence-results.md)
- 外部镜像定义（只读核对）：`/opt/mirrorstrike-container/container/Dockerfile.zero-prior-{hosted,local}` 与 `zero-prior-{hosted,local}/`（本地 commit `f67b8b4`，未 push）
- 真实平台形态证据（只读本机缓存/日志）：`/opt/mirrorstrike/benchmark/tsec/logs/archive-run-tsec-*/challenges.cache.json`、`/opt/mirrorstrike/configs/benchmark.example.yml`；不包含任何 token/key/flag 明文。
