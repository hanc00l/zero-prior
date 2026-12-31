# Local 独立镜像、tsec 调度策略复核改造与 RUNBOOK 取舍分析（本轮报告）

> 日期：2026-12-31  
> 用户当轮指示：1) 制作用于 local 模式的独立镜像文件（随后补充明确：**Local 独立镜像不需要压缩，只有托管模式才需要**）；2) 复核 tsec 调度器代码与策略：同时 3 个并发槽位、每题 20 分钟、最多尝试 1 次、多 flag 题限时 1.5 倍、benchmark 总时长 90 分钟；参考 mirrorStrike 支持指定排除/只选题目列表；策略可通过代码常量修改并支持测试时环境变量传入；3) 探讨是否有必要参考 mirrorStrike 制作运维 RUNBOOK。  
> 边界：本轮所有运行验证均在**本地仿真平台与本地 mock 模型**上完成，**未连接真实 tsec 平台、未发送真实 start/close/submit、未消耗真实模型 token、未修改外部原 Dockerfile 或原镜像、未合并/推送发布分支**。RUNBOOK 仅作分析探讨（见 §4），未擅自创建文件。

---

## 1. Local 独立镜像（本地 Docker 镜像，不压缩）

### 1.1 交付形态（遵循用户补充纠正）

- **只保留本地 Docker 镜像库中的独立自包含镜像**：`zero-prior-local:latest`（镜像 ID `sha256:723933b90c418e8521046f26cbccf44f8ba53a17307610ff1e94f2877763fa4f`）。
- **不生成任何压缩包**：构建过程中曾按惯性导出过一次压缩文件用于测试，在用户明确纠正“Local 独立镜不需要压缩，只有托管模式才需要”后，**已立即删除该压缩包（及全部临时残留）**，并将构建脚本改为**只做本地 Docker 镜像构建与自检**（传入导出相关参数直接报错）。
- 外部容器仓库新增专用文件（原文件全部未动，`git status` 仅未跟踪新增项）：
  - `/opt/mirrorstrike-container/container/Dockerfile.zero-prior-local`；
  - `/opt/mirrorstrike-container/zero-prior-local/build-zero-prior-local.sh` 与 `README.md`。

### 1.2 Local 镜像特性（与 Hosted 送审镜像对照）

| 维度 | Local 独立镜像 `zero-prior-local:latest` | Hosted 专用镜像 `zero-prior-hosted:a1` |
|---|---|---|
| 用途 | local 模式下供宿主机调度器拉起的**自包含 Agent 容器镜像**（也可 `docker run -it` 手工进 bash 调试） | 上传 tsec 平台托管闭卷评测的 all-in-one 镜像 |
| 压缩导出 | **不压缩、不导出**（仅存于本地 Docker） | 需导出压缩包并过 `<3072 MB` 门禁 |
| 模型网关 | `ZP_RUN_MODE=local`：**不改写**，直连配置的公网/自定义 `base_url` | `ZP_RUN_MODE=hosted`：强制改写 `*.tsecbench.gw` 并 fail-closed |
| 模型 key | **不烘 key**（硬断言无 `/etc/zero-prior/model-key`），运行时由 host `ZP_MODEL_API_KEY` → 容器 `DEEPSEEK_API_KEY` env 注入 | BuildKit secret 烘 `/etc/zero-prior/model-key`（`0400`） |
| 入口与运行身份 | 默认 `CMD ["/bin/bash"]`（无固定 ENTRYPOINT，调度器用 `--entrypoint` 调 `entry.ts`）；自包含模式下以**宿主 uid/gid** 运行容器（`--user`），使 session Trace 在宿主机可直接读取与清理 | `ENTRYPOINT` 直驱 `node cli.ts`（PID 1 为 Node 本体，擦除初始栈 token） |
| 运行时挂载 | **零宿主源码/依赖挂载**（镜像内置 Node26/DSH/`src`/`dsh`，仅挂载本题可写 `dsh-home` 与 `workspace`） | 零挂载，全内置 |
| 共同安全边界 | 无 PG/Redis 服务端、无 `/opt/mirrorstrike`、无 KB、每槽位独立 IP + iptables `IP:port` 白名单（仅限本地子容器模式） | 同左（hosted 用凭证域隔离） |

### 1.3 Local 镜像端到端仿真结果

- 测试脚本：[tests/integration/local-standalone-image-sim.ts](../../tests/integration/local-standalone-image-sim.ts)（直接以子进程启动真实 `src/scheduler/cli.ts`，模型为本地 mock SSE，平台为本地 `/openapi/v1` 仿真服务）；
- 结果标记：**`LOCAL_STANDALONE_IMAGE_SIM_OK`（退出码 0）**；
- 验证事实：
  - 自包含容器不挂载宿主任何运行时源码/依赖，两题全部在平台判满分完成，`fullySolvedThisRunCount = 2`，`promptPurityViolations = 0`，`modelRequestsAfterGoalDone = 0`（早停后 0 额外模型请求）；
  - 以宿主 uid 运行后，宿主调度器可正常派生 `metrics` 与 `promptPurity`（首轮未加 `--user` 时容器 root 的 `0700` sessions 目录导致宿主读取 EACCES，已修复并复测通过）；
  - 环境变量 `BENCHMARK_ONLY` 与 `BENCHMARK_EXCLUDE` 在真实 CLI 链路下生效（见 §2.4）；
  - 自包含 local 模式下 iptables `IP:port` 隔离生效：同 IP 未授权端口与平台控制面端口全部被阻断（`FORBID_BLOCKED`/`PLATFORM_BLOCKED`），`env` 与 `/proc/1/environ` 无平台 token，零容器与 iptables 链残留。

---

## 2. tsec 调度器代码与策略复核及改造结果

### 2.1 策略常量集中（代码可改 + 测试时环境变量可传）

新增 [src/scheduler/policy.ts](../../src/scheduler/policy.ts) 作为**唯一策略常量与预算解析模块**，`TSEC_POLICY_DEFAULTS` 当前值严格按用户指定：

| 策略项 | 代码常量（`TSEC_POLICY_DEFAULTS`） | 对应环境变量（测试覆盖用） | CLI 参数（最高优先级） |
|---|---|---|---|
| 并发槽位数 | `slots = 3` | `BENCHMARK_SLOTS` | `--slots` |
| 单题基础时间（分钟） | `perTaskMinutes = 20` | `BENCHMARK_PER_TASK_MINUTES` | `--per-task-minutes` |
| 多 flag 题时间倍率 | `multiFlagBudgetMultiplier = 1.5`（多 flag = `20 × 1.5 = 30` 分钟） | `BENCHMARK_MULTI_FLAG_MULTIPLIER` | `--multi-flag-multiplier` |
| 每题最多尝试次数 | `maxAttempts = 1` | `BENCHMARK_MAX_ATTEMPTS` | `--max-attempts` |
| benchmark 总时长（分钟） | `windowMinutes = 90` | `BENCHMARK_WINDOW_MINUTES` | `--window-minutes` |
| 收尾预留（分钟） | `closeReserveMinutes = 2` | `BENCHMARK_CLOSE_RESERVE_MINUTES` | `--close-reserve-minutes` |
| 只选列表（白名单） | 空（不过滤） | `BENCHMARK_ONLY`（逗号分隔） | `--only` |
| 排除列表（黑名单） | 空 | `BENCHMARK_EXCLUDE`（逗号分隔，**排除优先**） | `--exclude` |
| local 自包含镜像（可选） | 未设（沿用原 local 挂载模式） | `ZP_LOCAL_IMAGE` | `--local-image` |

- 修改策略有两种方式：**改 `policy.ts` 中 `TSEC_POLICY_DEFAULTS` 常量**（永久修改默认基线），或**测试/临时运行时通过环境变量传入覆盖**（环境变量优先于代码常量，CLI 显式参数优先于环境变量）；非法值（如 0、负数、非数字）由纯函数立即抛错 fail-fast。
- 预算按客观 flag 数量计算（`totalFlagCount > 1` 即多 flag，来自平台 `flag_count` 字段），**不使用 `difficulty` 标签**；单题 Brief `budget` 行写真实生效的分钟数（多 flag 写 30、普通写 20），与实际 `maxMs` 硬超时完全一致。

### 2.2 复核中发现的 3 个调度逻辑问题与修复

对照用户给定策略逐行复核 `runner.ts`/`attempt.ts`/`cli.ts`/`core.ts` 后，发现并修复了以下问题：

1. **原默认策略与用户新基线不符（已改）**：原代码默认是 `slots=3, perTaskMinutes=25, maxAttempts=2, windowMinutes=480, closeReserve=3`，且无多 flag 倍率、无预算入队判断。现已统一到 `TSEC_POLICY_DEFAULTS` 的 `3 / 20m / ×1.5 / 1次 / 90m` 基线。
2. **【诚实性/预算失真】开新题不看本题预算导致“Brief 写 30 分钟实际只跑几分钟”**：
   - 原逻辑只看固定收尾预留（3 分钟）就允许开新题：在 90 分钟窗口下，第 80 分钟仍可派发一道 30 分钟的多 flag 题，第 90 分钟硬窗口熔断会提前 20 分钟杀掉它——模型收到的 Brief 承诺 30 分钟却提前被砍，体验不诚实且浪费环境配额。
   - 修复：新增纯函数 `pickNextDispatchableIndex` 与 `taskBudgetMinutes`——**开新题前判断“本题完整预算（20 或 30 分钟）+ 收尾预留”能否放进当前剩余窗口**；若队首题放不下但后面有较小预算的题能放下，选择第一个放得下的题（不因一个 30 分钟的题卡住后面还能做的 20 分钟题）；若剩余任务全部放不下，停止开新题并在 `summary.json` 新增 **`notAttemptedWindowSkipped`** 列表如实记录这些题因窗口不足未尝试（其 `attemptsUsed = 0`，绝不冒称跑过）。同时到达 90 分钟硬窗口时立即终止在跑任务并执行 `close` 收割。
3. **CLI 参数解析绕过 env 与硬编码默认值（已统一）**：
   - 原 `cli.ts` 用硬编码 `25`/`480` 等作为 fallback 分散在各参数行，与代码常量分散不同步。已统一收敛为 `resolvePolicyFromEnv(process.env)` 读取 `policy.ts` 常量与环境变量，再由 CLI 参数覆盖；
   - 顺带修复：模型 key 文件解析抽出 `resolveModelKeyFile`（支持 hosted 默认 `/etc/zero-prior/model-key` 兜底，避免镜像 ENV 出现 `KEY` 字样触发 BuildKit 敏感词告警）。

### 2.3 与 mirrorStrike 切片规则的逐项对照（只读核实）

对照 mirrorStrike `schedlib.py` 的 `env_only_list` / `env_exclude_list`（`tsec_platform.py` 同管道）：
- **分隔符**：mirrorStrike 为逗号分隔并 `strip()` 空白；我们 `parseCodeList` 支持逗号与换行（逗号行为与 mirrorStrike 完全一致，空字符串返回 `[]` 表示不过滤）；
- **优先级**：mirrorStrike 明确“`BENCHMARK_EXCLUDE` 黑名单排除优先于 `BENCHMARK_ONLY` 白名单”；我们 `filterChallengeCodes` 先判 `exclude` 再判 `only`，完全一致；
- **生效阶段**：都在 `GET /challenges` 拉取题单后、派发前过滤，切片外题目绝不 `start`；切片轮分数与全量轮不可直接比的提醒同样适用于我们（报告/运维建议中注明）。

### 2.4 单测与仿真验证

- 新增 [tests/unit/tsec-policy.test.ts](../../tests/unit/tsec-policy.test.ts)（6 项）：常量默认值精确核对、单/多 flag 预算计算（20/30）、env 覆盖与非法值抛错、CLI 覆盖优先级、逗号切片与排除优先、窗口内按预算挑选任务纯函数（65 分钟处 30m 题被跳过而 20m 题可派发、70m 全放不下、90m 硬截止返回 -1）、自包含 local Docker plan 无宿主运行时挂载且带 `--user`；
- **单测全量 117/117 通过**，`tsc --noEmit` 通过；端到端仿真 `LOCAL_STANDALONE_IMAGE_SIM_OK` 在默认策略原值（未缩放任何分钟数）下验证通过。

---

## 3. 与 mirrorStrike 运维 RUNBOOK 的探讨结论（仅分析，未写文件）

### 3.1 结论：有必要做一份“轻量运维手册”，但不应照搬 mirrorStrike 的 619 行重型 RUNBOOK

只读核查了 mirrorStrike `benchmark/tsec/RUNBOOK.md`（共 **619 行**）的结构与定位。它的副标题是“运维手册（**运维 Agent 执行契约**）”，主要内容包含 9 大块：角色生命周期、目录事实源、启动新轮、**每 15 分钟硬性巡检**、异常处置决策表、**赛中参数微调（`POLICY_PATCH` 热更 / 补丁文件物化）**、终态收尾、仿真自测等。

**mirrorStrike 之所以需要这么厚的 RUNBOOK，根子在于它的系统架构重**：常驻 Master/server/worker/PG/Redis/guard/pi 等 7+ 进程组件、共享数据库账本、热更新状态机参数、后台守护与重启恢复、给运维 Agent 的提示词契约——这些运维复杂度本质上是**重型架构自身制造出来的运维负担**。

而 Zero-Prior 的最小 tsec 系统刻意走极简路线：
- **单进程顶层调度器**，无 PG/Redis/Worker/guard，无内部状态机账本（账本真相以平台回执为准）；
- **策略启动前由常量/env 一次性定死，不做赛中热更**（符合候选包冻结与纯净原则）；
- **无后台守护巡检需求**，每题开前/结束自动 `close`，窗口到点自动收割退出，summary 与事件 JSONL 自解释。

因此：**如果照搬 mirrorStrike 的 RUNBOOK，会把我们系统根本没有的复杂度（热更参数、重启恢复、15 分钟硬巡检、运维 Agent 剧本）重新请回来，违背最小系统初衷。**

### 3.2 但有一份 120–180 行的轻量《tsec 运行与应急手册》仍然值得做（仅给人看，绝不进 Agent 世界）

面向真实 tsec 开跑时的人类操作者（或协助运维的 DSH 会话查阅），有几个**防呆刚需**值得写成一份简明参考（建议放 `docs/references/tsec-runbook.md`，归 `references/` 非规范类，明确“不进入任何模型上下文”）：

1. **开跑前 10 项检查清单（防白跑/防冲突）**：OpenVPN 连通与路由（local）/ 无需 VPN（hosted）；`BENCHMARK_TOKEN` 有效且已轮换（未明文落盘）；确认平台当前无人/无其它实验占用（`only`/`exclude` 切片下只碰自己切片，但开题前清场 `close` 仍可能影响同名残留环境）；模型 API key 额度与公网 `base_url` 可达（local）/ `*.tsecbench.gw` 自检通过（hosted）；本地磁盘与内存余量（3 容器并发）；Docker `zp-agent-net` 网络与 sudo `iptables` 权限可用。
2. **标准启动命令速查（local 与 hosted 各 1 段）**：包含默认策略常量（3 槽位/20m/多 flag 30m/1 次/90m）、`BENCHMARK_ONLY`/`BENCHMARK_EXCLUDE` 逗号切片用法、`ZP_LOCAL_IMAGE` 自包含 local 镜像指定方式、环境变量临时调参示例（测试时怎么用短窗口跑验证），以及 local 启动脚本封装建议。
3. **运行期怎么安全“看”而不“打扰”**：只看 `runs/.../scheduler-events.jsonl` 和最终 `summary.json`（字段速查：`gainedCorrect`、`notAttemptedWindowSkipped`、`leakedEnvCount`、`promptPurityViolations`）与平台官方网页/只读 `GET /challenges` 状态；**严禁**在跑的过程中手动对同名 `unique_code` 发 `start`/`close` 或用其它脚本跑同一 token 的实验。
4. **异常停机与应急清理决策表（最实用的一块）**：
   - `401/403` 累计 5 次触发 `auth_fail_closed` 退出后：先换有效 token 再开，不要原地盲重试；
   - 进程被强杀 / 机器断电后平台环境残留：在确认无其它轮次占用后，用给定的小段 `close` 脚本按 `summary` 或平台 `container_status` 清理未关闭的 `unique_code`（提醒关闭会终止该题环境）；
   - 本地 `zp-tsec-*` Docker 容器或 `ZPAG-*` iptables 链残留的识别与清理命令（区分单槽位链与全量兜底清理）；
   - 模型网关改写报错或 `.tsecbench.gw` 不可达时的 fail-closed 表现。
5. **收尾与纪律对账**：local 题号接触后登记 `exposure-log`；核对平台最终分与本地 `gainedCorrect` 口径差异（初始账本已有 flag 不计入增量）；hosted 只看平台最终分、不做侧路、不用单轮分数调 prompt。

**不建议写进手册的东西**：赛中改策略（我们的常量策略就故意不允许热改）、每 15 分钟强制汇报、自动重启守护脚本、写给解题模型看的运维话术。

是否要把上面这份 120–180 行轻量手册写成正式文件 `docs/references/tsec-runbook.md`（并可加一个 `scripts/` 下的安全应急清理小工具），请用户拍板后再执行。
