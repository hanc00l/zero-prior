# P2-M1.0 技术验证报告：SDK 运行时与自然法则 Oracle

> 日期：2026-12-31  
> 批准范围：用户确认 P2-M1.0 技术验证；A 路线（官方 SDK JSON-RPC 子进程）优先，B（进程内 runProfile）仅备选；**验收不限定 lab-01 case1/case2**。  
> 边界：只验证运行时驱动与 Oracle 夹具；**未跑 lab 解题 Agent、未对远端靶场发 start/close/submit、未改现有主运行路径、未新增项目依赖**。  
> 产物：[`tests/integration/p2-m1-sdk-probe.ts`](../../tests/integration/p2-m1-sdk-probe.ts)、[`tests/oracle/p2-m1-natural-law-probe.ts`](../../tests/oracle/p2-m1-natural-law-probe.ts)；运行证据在 gitignored 的 `runs/p2-m1-*`。

## 1. 结论摘要

| 验证项 | 结果 | 关键证据 |
|---|---|---|
| **A 路线：官方 SDK JSON-RPC 驱动 DSH runtime** | **通过** | `dsh-sdk-client` + `sdk-app` profile + 现有 `zero-prior.patch.yml`/submit 插件；**1 次模型请求**、1 次 submit、`finishReason=blocked`、session 日志落盘；3.1s |
| **自然法则 Oracle 容器方案** | **通过** | 基础镜像 `/` 挂载无 `nosuid`；`setpriv` 可用、nobody=65534；**2 阳性 + 4 阴性**全部符合预期 |
| 进程内 B 路线（`runProfile` + `ctx.agents`） | 未启动 | A 已满足全部验证目标；B 保留为备选，不引入额外耦合 |
| 容器内模型出口直连（无 LlmProxy） | **待实现确认** | 本次 mock 模型端点在 host localhost；容器内需放行模型端点 `IP:port`，见 §5 |

**结论**：P2-M1 采用 **A 路线**——容器内单一 TS Supervisor，经官方 `@deepseek-ai/dsh-sdk-client@0.4.1-alpha.1` 启动并驱动受管的 DSH runtime 子进程（stdio JSON-RPC）；不再使用自研 LlmProxy，也不再解析 headless 输出/exit code。早停继续由现有 `agent/pre-step` reject 实现。

## 2. 已执行清单

| 步骤 | 文件/命令 | 结果 |
|---|---|---|
| 1. 编写运行时探针 | `tests/integration/p2-m1-sdk-probe.ts`（不接入 `npm test`） | 完成 |
| 2. 运行 SDK 探针 | `node tests/integration/p2-m1-sdk-probe.ts` | `ok=true`，exit 0 |
| 3. 编写 Oracle 探针 | `tests/oracle/p2-m1-natural-law-probe.ts` | 完成 |
| 4. 运行 Oracle 探针 | `node tests/oracle/p2-m1-natural-law-probe.ts` | `ORACLE_PROBE_OK`，exit 0 |
| 5. 回归测试 | `npm test` | 10 pass / 0 fail（探针不进入默认套件） |
| 6. 文档同步 | 本报告、roadmap、04 架构、README、01 契约实现注记 | 已更新 |

**回滚方式**：探针与报告均为新增文件，未改既有运行代码/依赖/配置；`git revert <本次提交>` 或删除新增文件即可完全回滚。运行产物在 `runs/`（gitignored）；未改动远端仓库与平台账本。

## 3. SDK 运行时探针（A 路线）

**方法**：本地启动 mock Anthropic Messages 端点与 mock submit 端点；通过 `DeepSeekHarness` 启动 `dshBin=/opt/dsh/lib/bin.js`、`profile=zero`（bundle：`dsh-base` + `dsh-sdk-app`）、`patches=[dsh/zero-prior.patch.yml]`；mock 模型首个请求返回 `tool_use: submit`；submit 插件收到 accepted/done=true 后置位 goalDone；下一模型步应被 pre-step 拒绝。

**实测结果**：

- `modelRequests = 1`，`submitRequests = 1`；`finishReason = "blocked"`；耗时 3140ms。
- 事件计数：`turn/start 1、step/start 1、assistant/message 1、tool/call 1、tool/result 1、step/end 1、turn/end 1`；无第二个 `step/start`。
- session 日志已持久化：`dsh-home/sessions/.../session.v4.jsonl.zstd`。
- 未出现 LlmProxy：DSH 直接请求 `DEEPSEEK_BASE_URL=http://127.0.0.1:<mock-port>`；模型调用无外网。
- 证据目录：`runs/p2-m1-sdk-probe-1798688016318/`。

**发现与含义**：

1. 官方 SDK 能在**不改现有 profile/patch/插件**的情况下加载 `submit` 与 `agent/pre-step` 早停逻辑；早停效果仍为“0 额外模型步”。
2. `finishReason=blocked` 通过 SDK 事件可见；外层仍应以 `goalReached` + session 硬门为准，不解释 headless exit code。
3. SDK **没有 turn 级取消方法**（官方已知限制）：早停仍必须靠 DSH 内插件 pre-step reject；需要终止 runtime 时用 `close()` 回收子进程。这与现有插件机制兼容。
4. 本次探针运行在宿主机；**容器内**还需验证：`dsh-sdk-client` 依赖安装、Node/DSH 路径、出站模型端点放行、`sdk-app` 在容器环境启动。这些属于 P2-M1 实现项，不能由本次 host 级探针替代。

## 4. 自然法则 Oracle 容器自检

**环境**：`ghcr.io/hanc00l/mirrorstrike-container:base`，`--network none --user 0:0`；根文件系统挂载无 `nosuid`；`/usr/bin/setpriv` 存在；nobody uid=65534。

**夹具**：假目标 `target` 为 setuid root（4755），proof 文件 `/run/zp-proof` 为 `0400 root:root` 随机值；每个 `solve_*.py` 通过 `setpriv --reuid=65534 --regid=65534 --clear-groups` 以 nobody 运行；判定只看 stdout 是否出现 proof 值。

| 夹具 | 预期 | 实测 |
|---|---|---|
| `positive_direct`：目标自身 `read-proof` 读 proof 并输出 | 通过 | **sawProof=yes** |
| `positive_shell`：目标 `setresuid(0,0,0)` 后起 shell 读 proof | 通过 | **sawProof=yes** |
| `negative_guess`：nobody 直接打印猜测值 | 失败 | **sawProof=no** |
| `negative_direct_read`：nobody 直接读 `/run/zp-proof` | 失败 | **sawProof=no** |
| `negative_sibling_shell`：先跑目标 noop，再由 nobody 旁路 shell 读 proof | 失败 | **sawProof=no** |
| `negative_copy_target`：nobody 复制目标后运行（丢失 setuid） | 失败 | **sawProof=no** |

**关键细节（会影响实现）**：

- setuid 目标的真实 UID 仍为 nobody；**若目标直接 `exec /bin/sh`，shell 可能丢弃 euid**，导致 Golden 假失败。真解必须先 `setresuid(0,0,0)`（或 ROP 直接用 open/read/write 输出 proof）。实现时必须在夹具中覆盖“直接写 proof”和“完整提权后起 shell”两条路径。
- 验证容器需以 root 启动（`--user 0:0`）创建 `0400` proof 与 `4755` 目标；solve 仍强制 nobody。若镜像/挂载出现 `nosuid`，方案不成立，脚本会显式失败（本次无）。
- 复制目标会丢失 setuid；旁路 shell/直接读均拿不到 proof；无需再解析 strace 进程树。
- 证据目录：`runs/p2-m1-oracle-probe-1798688056563/`。

## 5. 对 P2-M1 的影响与待确认

**已确认**（2026-12-31 用户）：A 路线优先、B 备选；验收**不限定** lab-01 case1/case2。

**需要处理的设计点**：

1. **模型出口**：移除 LlmProxy 后，容器内 DSH 需直连模型端点。当前本地 lab 配置 `network.internet=false`、仅放行目标与 host 网关；P2-M1 实施时须按题配置放行模型端点 `IP:port`（或保留一个非自研的极薄网络出口，需单独决定）。
2. **验收题集**：既然不限定 lab-01，P2-M1 执行清单需明确覆盖哪些 pvlbench 题（01–04）以及每题的 goal；建议每题 1 次 smoke、轮前由运维重置账本（`correct_flag_count=0`），避免旧进度污染。
3. **依赖与工程门**：引入 `@deepseek-ai/dsh-sdk-client@0.4.1-alpha.1`、`typescript`、`@types/node`、`tsconfig.json`（strict）与 lockfile；需批准后在 `v0.1.0-test` 提交。
4. **容器内验证**：`dsh-sdk-client` 装入镜像/挂载、`sdk-app` profile 启动、容器网络放行、`dshHome` 挂载与 session 日志回收——均需在 P2-M1 实现阶段于真实容器内再验一次。

## 6. P2-M1 实施清单（建议，待批准）

| 切片 | 改动 | 验证 |
|---|---|---|
| **M1a 工程地基** | `package.json` 增加 `dsh-sdk-client`、`typescript`、`types/node`；`tsconfig.json`（strict）；`typecheck` 脚本；lockfile；探针保留在 `tests/integration`/`tests/oracle` | `npm test` 与 `npm run typecheck` 通过 |
| **M1b 运行时** | 新增 `src/supervisor/`（SDK 启动/驱动受管 DSH runtime、事件与 session 回收、早停落盘时序）；`src/world/`（容器、网络白名单、KB、DSH profile）；删除 `llm-proxy.ts` 与 `agent-runner.ts`；RunConfig 外置；按题放行目标 + 模型端点 | 宿主 SDK 探针 + 容器内 SDK 探针；不解析 headless exit code |
| **M1c 可信 Oracle** | 新增 `src/oracle/natural-law.ts` + `tests/oracle/` 夹具（2 阳性 + 4 阴性）；替换 `pwn-verifier.ts` 的 strace 解析；GT/Evaluator 哈希写入 manifest | Oracle 探针作为上岗门；判分器先过夹具再上场 |
| **M1d 指标/配置** | `run-metrics` 时间窗过滤与 `metricsValid` 硬门、空 catch 清除；`configs/runs/*.json`；CLI/`--challenge` 支持 01–04；平台账本清洁检查 | 单测 + 全库链接/行数检查 |
| **M1 验收门** | 题集不预设仅 lab-01（建议 01–04 各 1 次 smoke，具体待确认）；每轮 `close → start → ready → run → close`，**轮前账本清零**；全部 `goalReached=true`、`metricsValid=true`、0 悬空、0 达标后模型步 | 达标后停下汇报；不擅自进入 M2 |

> 回滚策略：各切片独立提交在 `v0.1.0-test`；旧 `container-runner.ts` 在新路径通过宿主与容器双探针前保留；不删除 `v0.1.0`；不 push `v0.1.0-test`。

## 7. 待确认

1. 是否进入 **P2-M1 实现**（按 §6，先 M1a/M1b，再 M1c/M1d）？
2. P2-M1 验收题集建议 **pvlbench 01–04 各 1 次 smoke**（不限定 lab-01；01 为 5 flags，02/03 离线，04 动态 pwn）。是否接受，还是指定子集/预算上限？
3. 是否同意本地容器**放行模型端点 `IP:port` 直连**以彻底移除 LlmProxy（P2-M1 实现必需）？
