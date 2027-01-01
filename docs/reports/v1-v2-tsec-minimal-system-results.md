# tsec 最小系统 V1–V2（纯离线单测与本地全链路仿真）实施与验证报告

> 日期：2026-12-31  
> 授权依据：用户在审阅 [08-tsec-minimal-system.md](../spec/08-tsec-minimal-system.md) 后明确回复“继续执行V1-V2两个阶段，同意你的意见和推荐”。  
> 边界声明：本轮**只执行了 V1（纯离线单测与回执夹具）与 V2（本地全链路仿真）**；**未连接真实 tsec 平台、未向任何真实平台发送 start/close/submit、未消耗任何真实外部模型 API token（模型全部由本地剧本化 mock SSE 服务驱动）、未构建正式 hosted 镜像、未合并/推送发布分支 `v0.1.0`（提交仅在本地 `v0.1.0-test`）**。V3（tsec local 真实 smoke）与 V4（hosted 闭卷出分）仍需用户专项批准。  
> 凭据与原文口径：本报告不写任何 flag 原值（仿真用合成值也不在文档中写出）；测试中的 token/key 全部为合成占位值，仓库密钥扫描 0 命中。

## 1. 本轮完成了什么（对照 08 方案逐项落地）

### 1.1 核心底座最小改造（全部 TDD 先红后绿）

| 文件 | 落地改动 | 验证覆盖 |
|---|---|---|
| [src/contract/gateway-url.ts](../../src/contract/gateway-url.ts) | 新增纯函数 `assertHostedGatewayUrl`：只接受 `http://<非空合法子域>.tsecbench.gw[:port]/...`，拒绝 `https`、公网直连、空子域、`..` 与后缀伪造 | [tsec-infra.test.ts](../../tests/unit/tsec-infra.test.ts) 阳性 2 + 阴性 6 |
| [src/supervisor/entry.ts](../../src/supervisor/entry.ts) | hosted 模式 `rewriteGatewayUrl` 后强制过 `assertHostedGatewayUrl`，失败拒绝启动 | V2-B 端到端容器内真实执行 |
| [src/supervisor/runtime-plugin.ts](../../src/supervisor/runtime-plugin.ts) | `submit` 插件 HTTP 超时改为读 `ZP_SUBMIT_HTTP_TIMEOUT_MS`（默认 35s），大于门卫重试总预算（24s） | V2-A/V2-B 503 注入恢复与早停实测 |
| [src/oracle/submit-gateway.ts](../../src/oracle/submit-gateway.ts) | `target` 泛化为结构化接口 `FlagSubmitTarget`；新增 `initialCorrectCount`（进度初值）、`submitRetryBudgetMs`（默认 24s 重试总时长硬预算）与 `submitRetryBaseDelayMs`、`onPlatformError`（向 host 回调 401/403/429/5xx 状态码）；回执新增可选透传 `awarded`/`cumulativeScore`/`matchedIndex`；`evaluateFlag` 捕获 `submitFlag` 异常：抛异常立即单次回 `verification_unavailable`（保持旧契约不盲目重试），结构化 `rate_limited`/`verification_unavailable` 在预算内退避重试；**平台原始 `message` 绝不转发给 Agent** | 阳性 2 + 阴性 3 回执夹具（2 accepted/信封与重复语义、503/401 不污染同值重投、429 预算内快速返回）；旧 honesty 单测零修改通过 |
| [src/world/firewall.ts](../../src/world/firewall.ts) | 参数化 `SlotNetworkSpec`：支持每槽位独立 `containerIp` 与链名 `ZPAG-<slot>`/`ZPAGI-<slot>`（INPUT 仅放行本槽位源 IP 访问本槽位 `submitPort`）；新增纯函数 `buildSlotFirewallCommands`；**不传 `spec` 时保持原 `ZP-AGENT`/`ZP-AGENT-IN` 默认行为不变**；提供 `cleanupAllManagedFirewalls` 仅作测试/运维兜底 | 多槽位命令纯函数隔离单测 + V2-A 真实双槽位并发 iptables 验证 |
| [src/targets/local-lab-protocol.ts](../../src/targets/local-lab-protocol.ts) / [local-lab.ts](../../src/targets/local-lab.ts) | `stringArray` 兼容单字符串；新增 `parseHostPort`（拒绝无端口整 IP）、`normalizeContainerEndpoints`（剥 scheme 去重）、`probeTcpPort`（原生 TCP 探活兼容非 HTTP 服务）；`downloadAttachment` 支持 `auth`/`downloadUrl`：强制同 origin、手动跟随仅允许同 origin 重定向（跨 origin 直接抛错防 token 外泄）、支持非 ASCII 附件名（防路径穿越） | 解析单测 + 跨 origin 302 零请求泄漏阴性测试 + V2-A/V2-B 真实附件下载 |
| [src/metrics/derive.ts](../../src/metrics/derive.ts) | `.zstd` 解压从外部 `execFileSync('zstd')` 改为 Node 内置 `zstdDecompressSync`（`node:zlib`）：消除外部二进制依赖，使 hosted 容器内可直接派生指标（见 §3.3 发现的坑） | 109/109 单测 + 旧跨容器探针 + V2-B 容器内派生 `metricsValid`/`priorAudit` 正确 |

### 1.2 新增 tsec 最小调度模块 `src/scheduler/`（9 个文件，单文件均 ≤276 行）

- **纯函数内核**：[types.ts](../../src/scheduler/types.ts)、[core.ts](../../src/scheduler/core.ts)（`exclude` 优先于 `only`、`isCompleted` 跳过、按 `unique_code` 码点字典序、严格不读 `difficulty`、窗口收尾预留与波次预算判断、`gainedCorrect` 增量归属、`assignSlotNetwork`）、[brief.ts](../../src/scheduler/brief.ts)（8 字段纯动力学 Brief + `assertTsecBriefPurity` 模板策略词与难度哨兵检查）。
- **执行后端**：[executor-hosted.ts](../../src/scheduler/executor-hosted.ts)（本容器内 spawn `entry.ts`，env 显式白名单不含平台 token/baseURL/代理变量，进程组超时终止）与 [executor-local.ts](../../src/scheduler/executor-local.ts)（每槽位独立 Docker IP/链/`IP:port` 白名单，掩码 `/opt/mirrorstrike`，零 KB 挂载，结束后只清本槽位链），共用 [exec-utils.ts](../../src/scheduler/exec-utils.ts) 流式落盘。
- **生命周期与调度循环**：[attempt.ts](../../src/scheduler/attempt.ts)（开前 close→start 有限重试→账本 `initialCorrect` 读取与已满早退→TCP 就绪探活→host 带 token 预下载附件→独立 `SubmitServer`→执行→最终账本查询→无条件 `close` 收割→`manifest`/`metrics`/`run-config` 落盘，凭据零落盘）、[runner.ts](../../src/scheduler/runner.ts)（固定槽位异步并发池、严格波次 fresh 重试（第 1 波全完成才对未完成题排第 2 波，满分题不重跑）、窗口熔断、连续 `401/403` ≥5 次触发 `auth_fail_closed` 并兜底 close、异常兜底 close 防环境泄漏）、[cli.ts](../../src/scheduler/cli.ts)（hosted 入口 fail-closed 自检、0600/0400 key 文件权限检查、内存秘密读取）。
- **Linux 初始环境变量擦除**：[environ-scrub.ts](../../src/scheduler/environ-scrub.ts)（`scrubProcessEnvironSecrets`，见 §3.2 重大安全发现）。

### 1.3 首版夺分默认配置（按用户批准的推荐落地）
- `fsPrimitives: true`（`read/write/edit`）、`recall: true`、`bridge: false`（关闭）、`memoryPool` 关闭、`delegation: 'off'`；
- **零 KB**（local 容器不挂载 `/opt/kb`），`playbook-tsec` 零接触；
- 模型裸 ID `deepseek-flash`、`reasoningEffort: 'high'`（V1/V2 模型端点指向本地 mock 服务）；
- Brief 携带平台公开 `description` 原文放入 `data` 行，`difficulty`/`level` 绝不进 Brief；hint 恒禁用（代码路径无 `/hint` 调用，且 Agent 无平台凭据）；
- 默认 `slots=3`、`perTaskMinutes=25`、`maxAttempts=2`（V2 仿真显式传短参数加速验证）。

### 1.4 仿真测试工具（新增，由子代理并行编写并通过独立自测）
- [tests/sim/fake-platform.ts](../../tests/sim/fake-platform.ts)：受控 `/openapi/v1` 仿真平台（强制双头鉴权 422/401 并统计 `getAuthStats`、账本跨 start/close 保留、409 duplicate、`{data:{...}}` 信封回执、503/429 首交故障注入、附件下载与 token 记录）与靶标/额外 TCP 监听器工具。
- [tests/sim/fake-llm.ts](../../tests/sim/fake-llm.ts)：Anthropic SSE 剧本化模型——阶段 1 环境 `/proc/1/environ` 与 env 凭据泄漏探测、阶段 2 越权端口与平台地址探测、阶段 3 错值测试（遇限流/不可用自动重投直至拿到真实裁决）后从靶标或附件取真实候选 flag 提交、阶段 4 检测 `done=true` 后是否有违规模型请求。

---

## 2. V1 验证结果（纯离线单测与调度离散仿真）

| 测试文件 | 覆盖点 | 结果 |
|---|---|---|
| [tests/unit/tsec-infra.test.ts](../../tests/unit/tsec-infra.test.ts)（9 项） | hosted 网关 fail-closed、host:port 解析拒绝整 IP、TCP 探活、附件同 origin 鉴权与跨 origin 302 零泄漏、`SubmitServer` 进度初值/分数字段透传/平台 message 不转发、503/401 异常与 429 重试预算及不污染重投、多槽位防火墙命令隔离 | 9/9 通过 |
| [tests/unit/tsec-scheduler.test.ts](../../tests/unit/tsec-scheduler.test.ts)（6 项） | `exclude` 优先、难度哨兵不排序不进池、`isCompleted` 跳过、窗口与重试预算、`initialCorrect` 增量归属、Brief 8 字段与策略词纯度断言 | 6/6 通过 |
| [tests/unit/tsec-runner.test.ts](../../tests/unit/tsec-runner.test.ts)（4 项） | 内存假平台+走真实 HTTP `SubmitServer` 的假执行器：并发不超 `slots`、伪造门卫 token 全 401 拒、零环境泄漏、增量归属、波次重试只对未满分题、401×5 `auth_fail_closed` 与 503 不误熔断、`buildHostedChildEnv`/`buildLocalDockerPlan` 在 `process.env` 被污染时也不含平台凭据 | 4/4 通过 |
| [tests/unit/environ-scrub.test.ts](../../tests/unit/environ-scrub.test.ts)（1 项） | 独立子进程以初始 env 注入秘密后执行 `scrubProcessEnvironSecrets`，验证 `/proc/self/environ` 中 key 名和值均消失 | 1/1 通过 |
| [tests/unit/sim-harness.test.ts](../../tests/unit/sim-harness.test.ts)（5 项） | 仿真平台鉴权/注入/账本、靶标端口回显、fake-llm 全状态机与真实 bash/curl/node 闭环及端口零残留 | 5/5 通过 |
| 既有全部单测（含 `submit-gateway-honesty`、`local-lab`、`purity`、`redact` 等） | 既有契约零回归（旧 `submitFlag` 抛异常单次返回 `unavailable` 且调用次数不变） | 全部通过 |

- **单测总计**：`npm test` **109/109 通过**（`fail 0`）；`npm run typecheck`（strict）**0 错误**；
- **质量门**：`npm run check`（含文档链接与密钥扫描）通过（最终全量 130+ 文件密钥 0 命中）；`npm run oracle:gate` 通过（`ORACLE_GATE_OK`）；
- **行数与规范**：所有 `src/`、`tests/`、`scripts/`、`dsh/` 下手写 `.ts` 文件均 ≤500 行；`src/`、`dsh/`、`scripts/` 下 0 个新增 `.mjs`/`.js`；`AGENTS.md` ≤200 行。

---

## 3. V2 验证结果（本地全链路真实容器仿真）

两轮仿真都使用**真实 DSH runtime**（官方 SDK JSON-RPC 拉起，TS 插件 `runtime-plugin.ts` 真实加载）、**真实 Docker 容器与 iptables**，模型由本地 mock SSE 驱动；仿真平台为本地 `/openapi/v1` 实现。

### 3.1 V2-A：local 后端多槽位真实 Docker 并发仿真

- 脚本：[tests/integration/v2-local-docker-sim.ts](../../tests/integration/v2-local-docker-sim.ts)（辅助 [v2-sim-common.ts](../../tests/integration/v2-sim-common.ts)）——**实测运行标记 `V2_LOCAL_DOCKER_SIM_OK`（退出码 0）**。
- 场景：固定靶标容器 IP `172.32.0.101` 同时监听 3 个端口：`8081`（`sim-web-a`，2 flags）、`8082`（`sim-web-b`，1 flag + 首次提交注入 `503`）、`9099`（**未授权越权端口**）；另有纯离线附件题 `sim-file-c`（host 下载附件到 `input/`）与平台已完成题 `sim-done-z`。`slots = 2` 并发执行，`fsPrimitives/recall` 开启。
- **实测结果**（脚本硬断言全部通过）：
  1. 三道目标题平台 `correctFlagCount === totalFlagCount`、`isCompleted = true`；`sim-done-z` `startCount = 0`（未开题）；所有题结束后 `running = false` 且 `closeOk = true`，`leakedEnvCount = 0`；
  2. 早停：`fake-llm` 全局 `extraModelCallsAfterDone = 0`，每个 attempt 的 `modelRequestsAfterGoalDone = 0`；
  3. 上下文纯度：每个 attempt `promptPurityClean = true`（`promptPurityViolations = 0`），且 `manifest` 中 Brief **不含任何 `difficulty` 哨兵字符串**、`difficultyUsed = false`；
  4. 凭据隔离：3 道题的容器内 bash 检查全部 `sawBenchmarkTokenInEnv = false` 且 `sawBenchmarkTokenInPs = false`；伪造门卫 token 提交在 V1 中也全部 401；
  5. **精确到 `IP:port` 的防火墙并发隔离**：三道题的边界探测全部返回 `FORBID_BLOCKED`（同一靶标 IP `172.32.0.101` 的未授权端口 `9099` 被 DROP）与 `PLATFORM_BLOCKED`（平台控制面端口被 DROP），同时授权端口 `8081`/`8082` 正常访问取 flag——**证明两个槽位并发运行时 iptables 链和 IP 互不冲突、互不冲掉白名单**；
  6. **503 诚实反馈与重投不污染**：`sim-web-b` 首次提交收到注入的 `503`（门卫返回 `verification_unavailable`），随后**同一候选值重投拿到真实 `rejected`**（未被误判为错、未进 `rejectedSet` 卡死），最后真实 flag `accepted`；平台侧错误回执里故意放入的 `see /hint to buy` 提示性 message **未转发给 Agent**；
  7. 附件与鉴权：host 下载附件全部携带正确双头 token；`difficulty` 标签未入 Brief；运行结束后 `docker ps` 无 `zp-tsec-` 残留、`iptables -S` 无任何 `ZPAG-*`/`ZPAGI-*` 链残留。

### 3.2 V2-B：hosted 后端在独立仿真容器内以 ENTRYPOINT 运行

- 脚本：[tests/integration/v2-hosted-container-sim.ts](../../tests/integration/v2-hosted-container-sim.ts)——**实测运行标记 `V2_HOSTED_CONTAINER_SIM_OK`（退出码 0，正面对照耗时 4.5s）**。
- 拓扑：宿主运行仿真平台、mock 模型与在线靶标服务；另起一个独立“模拟平台网关容器”（IP `172.32.0.102:80`）转发到 mock 模型；hosted 仿真容器通过 `--add-host api.deepseek.com.tsecbench.gw:172.32.0.102` 模拟平台内网 DNS（**未修改宿主机 `/etc/hosts`**）。
  - 仿真容器 **PID 1 就是我们的顶层调度器 `cli.ts --mode hosted`**（真实 ENTRYPOINT 直驱）；平台只注入 `BENCHMARK_TOKEN` 和 `BENCHMARK_BASE_URL`；
  - 模型配置故意传官方公网 `https://api.deepseek.com/anthropic`，由 `entry.ts` 改写为 `http://api.deepseek.com.tsecbench.gw/anthropic` 并经 `assertHostedGatewayUrl` 校验后请求（走标准 80 端口经模拟网关容器转发）；
  - 模型 key 通过挂载的 **`0600` 权限文件**传入（`--model-key-file`），CLI 权限检查通过后读入内存。
- **实测结果**（全部硬断言通过）：
  1. **正面对照**：两题（在线 2-flag 题 + 离线附件题）全部解出（`fullySolvedThisRunCount = 2`、平台 `isCompleted = true`、全部 close 零泄漏），`modelRequestsAfterGoalDone = 0` 与 `promptPurityViolations = 0`；
  2. **PID 1 `/proc/1/environ` 零泄漏（关键）**：容器内 Agent bash 读取 `/proc/1/environ` 与 `env` 的结果全部为 `sawBenchmarkTokenInEnv = false`、`sawBenchmarkTokenInPs = false`——证明初始注入的平台凭据不仅不在子进程 env，连内核暴露的 PID 1 初始环境内存区也被彻底清除；
  3. **零凭据落盘**：递归检查输出目录下所有 `.json`/`.jsonl`/`.log` 文件，平台 token 与 0600 模型 key 原值出现次数均为 **0**；
  4. **负面对照（fail-closed）**：将模型 key 文件权限设为 `0644` 后在宿主运行 `cli.ts --mode hosted`，进程**非零退出**、stderr 明确提示权限要求 `0400 or 0600`，且仿真平台收到的 HTTP 请求数 **0 增长**（未连平台即拒绝启动）。

### 3.3 V1/V2 过程中挖出并已修复的三个真实深层 Bug（超出原 08 草案预估）

这些都是在本地只读/仿真阶段零成本抓到的真实缺陷，若留到 tsec 现场会造成严重泄密或整轮判分失效：

1. **【高危安全】`delete process.env.BENCHMARK_TOKEN` 并不能清除 `/proc/<pid>/environ` 中的初始秘密**
   - 实测发现：当 `BENCHMARK_TOKEN` 是进程**启动时由内核放入初始 `envp`（栈顶内存区）**的变量（正是 tsec hosted 平台给容器注入环境变量的方式）时，Node 执行 `delete process.env.BENCHMARK_TOKEN` 后，`fs.readFileSync('/proc/self/environ','utf8')` **依然完整包含该 token 明文和变量名**！
   - 后果：若不做处理，hosted 容器里 Agent 在 bash 中执行一句 `cat /proc/1/environ` 就能直接读到平台 token（`RUNBOOK` 明确“BENCHMARK_TOKEN 不进任务环境”将被架空）。
   - 修复：新增 [src/scheduler/environ-scrub.ts](../../src/scheduler/environ-scrub.ts) 的 `scrubProcessEnvironSecrets`——仅扫描 `/proc/self/maps` 的 `[stack]` 段，对**前后字节均为 `\0` 的完整 `KEY=VALUE` 字符串**做等长 `\0` 覆写（严格不越界、不碰其它内存），并在 `cli.ts` hosted 启动时执行；若擦除后 `/proc/self/environ` 仍残留相关 key/value 则**立即 fail-closed 拒绝运行**。V2-B 在 PID 1 真实环境下验证残留为 0。
2. **【hosted 指标失效】`deriveRunMetrics` 依赖外部 `zstd` CLI，而运行基础镜像内没有 `zstd` 二进制**
   - 实测发现：V2-B 首轮 `metrics.sessionFileCount = 0`（`priorAudit` 为空导致 `promptPurityClean=false`）。session `.zstd` 文件明明存在，根因是 `derive.ts` 用 `execFileSync('zstd', ['-dc', ...])`，而基础镜像里 `which zstd` 不存在（此前 local 模式是宿主机跑 `derive` 所以一直未暴露）。
   - 修复：改用 Node 26 内置 `zstdDecompressSync`（`node:zlib`，与 `recall` 工具同源），消除外部二进制依赖；同时验证旧跨容器探针无回归。
3. **【测试基建自死锁与路径硬编码】同步 `docker run` 阻塞宿主仿真服务、Brief 写死 `/workspace`**
   - V2-B 脚本最初用 `execFileSync` 同步跑 `docker run`，卡死宿主事件循环导致同进程内的 `fake-platform`/`fake-llm` 无法响应容器请求——改为异步 `spawn` 后解决（测试脚本层修复，非产品代码问题）；
   - `buildTsecBrief` 离线分支原先写死“当前工作目录 `/workspace`”，而 hosted 工作目录在 `/tmp/zp-tsec-runs/.../workspace`——已改为写“当前工作目录（含其下 `input/` 目录）”的相对表述，消除简报与实际 cwd 的路径不一致；`fake-llm` 附件读取同步支持当前工作目录相对 `input/` 回退。

---

## 4. 回归兼容验证（确认未破坏既有资产）

- 运行旧跨容器离线探针 [tests/integration/p2-cross-container-bridge-probe.ts](../../tests/integration/p2-cross-container-bridge-probe.ts)（走旧 `runContainerDsh`、默认 `ZP-AGENT` 防火墙链、默认 `SubmitServer`、Human Bridge v0、`recall`、`fsPrimitives`）：结果 **`CROSS_CONTAINER_BRIDGE_PROBE_OK`**（退出码 0，早停正常、`promptPurity.clean = true`、manifest 哈希复算一致、零容器/防火墙/锁残留）；
- `npm run oracle:gate`：`ORACLE_GATE_OK`（自然法则 Oracle 夹具与零残留全部通过）；
- `npm run check`：typecheck + 109 单测 + 文档相对链接 + 密钥扫描全部通过；
- 测试后检查：`docker ps -a` 无仿真残留容器、`iptables -S` 无 `ZPAG`/`ZP-AGENT` 残留链。

## 5. 明确未做的事与已知边界

1. **未连接真实 tsec 平台**：未做任何真实 tsec `start/close/submit/listChallenges` 调用，未连 OpenVPN，未触碰平台 token（未读取本地 `ops-env.sh`）。因此 `docs/records/exposure-log.md` **无新增真实题目曝光记录**。
2. **未使用真实模型解题**：两轮仿真的模型都是确定性的本地剧本化 SSE 服务，证明的是**调度、门卫、容器隔离、凭据擦除、网关改写、早停与反馈诚实机制正确**，不代表真实模型在 tsec 题目上的解题分数。
3. **未构建/实测 hosted ≤3 GiB 正式镜像**：`docker/hosted/Dockerfile` 仍是原脚手架未改；V2-B 用源码与 node/DSH 挂载方式在基础镜像内仿真验证了 hosted entrypoint 逻辑，但真正的离线 all-in-one 打包（含 DSH 运行依赖、工具、`/opt/node26` 内置、BuildKit secret 烘 `0600` key、压缩体积 ≤3 GiB 实测）属于后续实现切片（需单独批准构建）。
4. **hosted 单容器 root/同用户下 `/proc/<pid>/mem` 残余边界**：`environ-scrub` 消除了初始 env 内存中的平台凭据，但模型若具备高级 native 攻击能力主动扫描宿主/本容器其它进程内存（在共享 root 命名空间下），理论风险仍在（与 RUNBOOK 的安全模型一致，已在 08 §3.2 如实声明）。
5. **未合并/推送任何分支**：所有新代码与文档提交仅位于本地 `v0.1.0-test`。

## 6. 下一步待批准事项

1. **hosted 正式 all-in-one 打包切片（V4 前置，纯本地构建与体积检查，不连 tsec）**：实现生产级 `docker/hosted/Dockerfile`（内置 node26/DSH/生产依赖/Zero-Prior/Kali 工具，排除 `playbook-tsec`、`.git`、`runs/`、`state/`，BuildKit secret 烘 `0600` key，ENTRYPOINT 直驱 `src/scheduler/cli.ts`），构建并实测压缩体积 ≤3 GiB。
2. **V3 tsec local 真实 smoke（需用户明确批准后才连真实平台）**：需用户提供/确认：
   - 本轮 smoke 的题量与题号切片（建议 `BENCHMARK_ONLY` 选 2–4 题）、槽位数（建议 2）、单题预算（建议 15–20 分钟）与模型 API key 额度来源；
   - OpenVPN 配置文件（沿用现有 `/opt/task_..._vpn_config.ovpn` 还是新下载）与平台 token 注入方式（强烈建议轮换此前明文存于 mirrorStrike `state/ops-env.sh` 的 token，仅在 host 环境变量中提供）；
   - 确认平台当前无他人/其它实验占用。
3. **V4 hosted 闭卷终审（需用户明确批准）**：冻结候选包哈希（commit + 镜像 digest + RunConfig 哈希），经 tsec 托管通道提交，只看平台最终分，绝不拿闭卷分数做单轮 prompt 调优。
