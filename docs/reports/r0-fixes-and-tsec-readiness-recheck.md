# R0 修复与本地 tsec 就绪复核报告

> 日期：2026-12-31  
> 授权：用户明确指示“按 R0 清单修复。key 复用现在不单独设置；VPN/平台 token 我在开跑前会提供。请修复后并复核是否本地 tsec 测试的环境、代码和脚本已就绪。”  
> 边界：本轮完成 R0 代码/测试/文档修复、本地独立镜像重建与就绪复核；**未连接真实 tsec、未启动 OpenVPN、未读取或使用任何真实 token/key、未 push、未做 hosted 真实 key 重建**。F3 按用户指示**不做单独的 key 隔离**，继续复用现有 key 注入方式并在文档中记录残余风险。

---

## 1. R0 修复清单与完成情况

| 编号 | 问题 | 本轮处理 | 验证 |
|---|---|---|---|
| F1（P0） | 多行平台题面破坏 8 行 Brief | `brief.ts` 新增 `normalizePlatformDescription`：在 Brief `data` 行内把换行/回车折叠为空格（保留语义、不改写内容）；manifest 仍记录原文 `descriptionSha256` | 新增多行/`\r\n`/`\r` 单测；本地仿真 `promptPurityViolations=0` |
| F2（P0/P1） | `start` 异常后盲目重发；空地址无附件时无人值守空跑 | `attempt.ts`：失败/超时后先只读 `getChallenge`；已有地址直接采纳不重发；活跃无地址→`infra_failed`；已完成→`already_satisfied`；确认未活跃才允许一次重试；`start` 成功后既无 `container_addr` 又无附件→`infra_failed`（`no_target_or_attachment`），有附件则保留纯离线路径 | 新增 4 项 attempt 单测（全部通过）；legacy 与 local 镜像仿真均回归通过 |
| F4（P1） | local 非 root 下 `/root/.sdkman` 不可读、`JAVA_HOME` 失效 | 两个专用 Dockerfile 将 JDK8 放到 `/opt/tools/jdk8`（移除 `/root/.sdkman` 重复拷贝与多余 chmod 层）；镜像 `ENV JAVA_HOME=/opt/tools/jdk8`、`PATH` 含其 `bin`；local 执行器自包含 env 显式设置 `JAVA_HOME`/PATH；hosted 子进程继承镜像可达 `JAVA_HOME`（兜底 `/opt/tools/jdk8`） | 重建 local 镜像后 uid 1000 实测 `java`/`javac` 均 1.8.0_482、`jadx` 1.5.6、`apktool` 3.0.2 可用；静态 Dockerfile 测试通过 |
| F5（P1） | 策略事实未完整落盘 | `summary.config`/根 `run-config.json` 增 `multiFlagBudgetMultiplier`、`localImage`（未指定为 `null`）；每题 `run-config.json` 的 `budget` 与 manifest `tsec` 增 `budgetMinutes`/`multiFlagBudgetMultiplier`/`localImage` | 单测断言 c-03（2 flag）`budgetMinutes=0.045`（0.03×1.5）等；仿真输出可见新字段 |
| F6（P1） | 题单网络失败误标 `auth_fail_closed` | `stoppedReason` 增 `platform_unreachable`；`listChallenges` 非 401/403 重试耗尽写 `platform_unreachable` + `fatalError: listChallenges_failed: ...`；`core.ts` 新增 `schedulerExitCode`：0 正常、2 auth、3 platform_unreachable/platform_circuit_breaker；`cli.ts` 使用该退出码与 `ok` | 新增 runner 分类/退出码测试；401 仍为 `auth_fail_closed`，网络错误为 `platform_unreachable` |
| F7（P2） | 运行时纯度断言未用难度哨兵 | `brief.ts` 新增 `collectBriefForbiddenFieldValues`：仅当 difficulty 字符串不是题面公开内容时作为哨兵；数字 `level` 不作子串哨兵（否则必与 flag 数/分钟数误撞），模板标签由新增 `/level\s*[:=]/i` 与既有 `/难度/` 等拦截；`attempt.ts` 接入 | 新增难度哨兵单测（题面含 hard 不误报、模板 `level:` 被拒） |
| F11（P3） | 文档陈旧/不一致 | 更新 `docs/spec/08` 状态、真实 tsec 字段/附件核对、默认参数表、start 语义、Brief 折行说明、残余边界与 JDK 路径；`docs/spec/01` §6.4 登记可选增量；`docs/references/tsec-runbook.md` 增 `platform_unreachable`/退出码/infra_failed 处置与 key 残余铁律 | `npm run check` 文档链接/密钥扫描通过 |
| F3（P1 安全残余） | 模型 key 同容器 `/proc` 可见 | **按用户指示不单独设置 key 隔离**；继续使用现有注入方式（local `ZP_MODEL_API_KEY` env / hosted 烘焙 key 文件）；已在审计报告、spec 08 与 runbook 记录残余，真实测试建议使用限额/可撤销 key | 未新增隔离实现；本轮未读取真实 key |

**未纳入 R0、保持现状的项**：F9（多波重试按 `perTaskMs` 预算，默认 `maxAttempts=1` 不触发）、F10（CLI 边角一致性，如 `--close-reserve-minutes 0`、only/exclude 归一化、默认 run-dir 叠前缀）；hosted 真实 key 重建与 V4 仍未做。

---

## 2. 验证证据（本轮实测）

### 2.1 代码与门禁

- `npm test`：**126/126 通过**（新增多行题面/难度哨兵、4 项 attempt、退出码、配置落盘、Dockerfile JDK 静态门禁等；原 117 项无回归）。
- `npm run typecheck`：0 错（strict）。
- `npm run check`：退出码 **0**（单测 126、typecheck、文档相对链接检查、密钥/GT 明文扫描 0 命中）。
- `npm run oracle:gate`：`ORACLE_GATE_OK`。
- `AGENTS.md`：89 行（≤200）；`src/tests/scripts/dsh` 手写 `.ts` 全部 ≤500 行。

### 2.2 本地独立镜像（`zero-prior-local:latest`）

- 重新构建成功：镜像 ID `sha256:082a4e57e31343cccbaf30ba40aa3c037dec05be239b3d6d1202cc37f586d47b`，大小 **6,045,706,587 bytes**（约 6.05GB）；**不压缩、无 tar 包**；构建自检通过（无 `/opt/mirrorstrike`、无 PG/Redis、无 `/etc/zero-prior/model-key`、`ZP_RUN_MODE=local`、运行时文件齐全）。
- 以宿主 uid 1000 实测：`/opt/tools/jdk8/bin/java`、`/opt/tools/jdk8/bin/javac`（均 1.8.0_482）、`/usr/local/bin/jadx`（1.5.6）、`/usr/local/bin/apktool`（3.0.2）全部可用；镜像内 `JAVA_HOME=/opt/tools/jdk8`；`/root/.sdkman` 已不再存在于镜像；无 key 文件。
- 将 JDK8 放到 `/opt/tools/jdk8` 且不再保留 `/root/.sdkman` 拷贝后，镜像体积从临时版本的 6.85GB 回到 6.05GB（避免 hosted 压缩包体积风险；hosted 镜像仍需 R4 重建并复测 `<3072MB`）。
- **注意**：`zero-prior-hosted:a1` 及其 2.3GB 压缩包是 R0 之前构建的旧镜像（仍含合成测试 key、旧 JDK 布局），**不可送审**；hosted 重建、真实 key 烘焙与压缩包体积复测留待 R4。

### 2.3 端到端仿真（本地、零真实平台/零真实 token）

- `node tests/integration/local-standalone-image-sim.ts --image zero-prior-local:latest`：`LOCAL_STANDALONE_IMAGE_SIM_OK`（真实 CLI + 本地独立镜像 + mock 平台/模型；默认策略原值 3/20m/×1.5/1/90m；早停；`promptPurityViolations=0`、`leakedEnvCount=0`、零残留；`summary.config` 已含 `multiFlagBudgetMultiplier=1.5` 与 `localImage=zero-prior-local:latest`）。
- `node tests/integration/v2-local-docker-sim.ts`：`V2_LOCAL_DOCKER_SIM_OK`（legacy local 挂载模式回归通过）。
- 仿真后核对：无 `zp-*` 容器、无 `ZPAG-*`/`ZP-AGENT*` iptables 残留；本轮新建的临时模拟目录已清理。

### 2.4 真实平台契约（只读核对，非实测）

- 真实 tsec 题单缓存无 `attachments`/`download_urls`；描述存在多行；离线附件由 `start` 后的题目容器提供（历史轨迹为 nginx）。当前实现已对多行题面折行，并以“空地址且无附件→`infra_failed`、有附件→离线题”的方式处理；真实 `start` 响应、附件交付与当前题单/占用仍需 R1/R2 验证。
- 平台提交字段 `data.correct/correct_flag_count/total_flag_count/awarded/matched_flag_index/duplicate` 与我们的解析一致（据 `benchmark.example.yml`）。

---

## 3. 本地 tsec 测试就绪复核

| 项目 | 状态 | 说明 |
|---|---|---|
| 代码修复与门禁 | ✅ | R0 已实施；126/126、typecheck、check、oracle gate 全过 |
| 本地独立镜像 | ✅ | `zero-prior-local:latest` 新 ID `082a4e57…`，含 R0 代码与 `/opt/tools/jdk8`；不压缩、无 key |
| 非 root 工具链 | ✅ | uid 1000 下 java/javac 1.8、jadx、apktool 可用 |
| 本地仿真 | ✅ | local standalone + legacy local Docker 均通过；无容器/防火墙残留 |
| 本地 Docker/iptables | ✅ | `zp-agent-net` 可用；`sudo -n iptables` 可用；无残留 |
| 模型端点 | ✅ | `api.deepseek.com` HTTPS 可达（无 key 返回 401）；真实 key 未读取 |
| OpenVPN | ❌（待用户） | 当前无 `tun` 接口；用户开跑前提供/启动 |
| 平台 token/base URL | ❌（待用户） | 未导出、未读取；用户开跑前提供（建议 `read -rsp` + 轮换） |
| 模型 key | ❌（待用户） | 复用现有注入方式，不单独设置；建议限额/可撤销 key |
| 平台题单/占用 | ❌（待 R1） | 尚未执行只读 `GET /openapi/v1/challenges` |
| 真实 `start`/附件/`close`/`submit` | ❌（待 R2） | 尚未执行；R1/R2 前不应视为“已跑通真实平台” |
| F3 key `/proc` 残余 | ⚠️ 已知并接受 | 按用户指示不单独隔离；本地用限额 key；hosted 前再评估 |
| 资源 | ⚠️ | 内存可用约 5.5Gi；3 个 all-in-one 容器并发峰值未实测；建议 R2 先 1 题 |
| hosted 送审镜像 | ⚠️ 非本轮 | `a1` 为旧镜像/合成 key，不可送审；R4 重建并复测体积 |

### 3.1 代码/脚本就绪结论

- **本地 tsec 运行所需的代码与脚本已就绪**：`cli.ts`/`runner.ts`/`attempt.ts`/`policy.ts`/双执行后端、错误分类与退出码、配置落盘、多行题面与难度哨兵、JDK8 环境均已在本地仿真与单测验证。
- **缺少的只是外部运行条件与真实平台验证**：OpenVPN、`BENCHMARK_BASE_URL`/`BENCHMARK_TOKEN`、`ZP_MODEL_API_KEY`（均由用户开跑前提供）；以及 R1 只读核对、R2 单题 smoke、R3 小切片正式策略。
- **启动前建议顺序**：
  1. 用户启动 OpenVPN，确认 `ip -br link` 可见 `tun*`、靶场路由可用；
  2. `read -rsp` 读入 `BENCHMARK_BASE_URL`、`BENCHMARK_TOKEN`、`ZP_MODEL_API_KEY`（不落盘/不入历史）；
  3. 执行 runbook §2.1 只读 `GET /openapi/v1/challenges`，确认题单/占用/多行描述/附件字段；
  4. R2 先跑 1 题 smoke（可按需用 env 缩短窗口作基础设施测试；正式策略不覆盖）；核对 summary/manifest/close/残留/`exposure-log`；
  5. R3 再跑 2–4 题小切片（默认 3/20m/×1.5/1/90m；切片不与全量比较）。
- 完整命令见 [tsec-runbook.md](../references/tsec-runbook.md) §3.2 与 §6.3；本轮已确认 `--local-image` 配置在本地仿真中生效（`summary.config.localImage` 写入）。

### 3.2 仍需注意的风险

1. **F3 模型 key 残余**：按用户指示复用现有注入、不单独隔离；本地测试请用限额/可撤销 key，且不要把 key 写进 `runs/` 或文档。
2. **真实平台契约未验证**：R1 前不假设当前题单/字段与缓存一致；R2 首题重点观察 `start` 返回、`container_addr`、离线附件交付、`submit` 回执与 `close`。
3. **3 容器并发内存峰值**：本机可用内存约 5.5Gi，R2 先 1 题，R3 前评估内存/CPU；如不足可用 env 调整 `BENCHMARK_SLOTS`（正式策略默认仍为 3）。
4. **hosted `a1` 已落后**：真实送审前必须用更新后的 Dockerfile 重新构建（真实限额 key），复测压缩包 `<3072MB` 与 JDK8/`JAVA_HOME`。
5. **F9/F10 未做**：当前默认 `maxAttempts=1` 与测试路径不受影响；若后续启用多波或依赖 `--close-reserve-minutes 0`，需先补。

---

## 4. 本轮边界与交付

- **修改了**：`src/scheduler/{attempt,brief,cli,core,executor-hosted,executor-local,runner,types}.ts`、相关单测（新增 `tests/unit/tsec-attempt.test.ts`）、`docs/spec/{01,08}`、`docs/references/tsec-runbook.md`、`/opt/mirrorstrike-container/container/Dockerfile.zero-prior-{hosted,local}`（JDK8 路径）；重建 `zero-prior-local:latest`。
- **未做**：真实 tsec 请求、OpenVPN、真实 token/key 读取、hosted 镜像重建、push、合并发布分支、F3 隔离方案、F9/F10。
- **外部容器仓库**：仅修改本项目新增的两个 Dockerfile（原 Dockerfile/原镜像未动）；将在本地 `master` 提交，不 push。
- **提交状态**：本轮改动提交到本地 `v0.1.0-test` 与 `/opt/mirrorstrike-container` 本地 `master`（均不 push）；具体提交见最终汇报。

---

## 附录：相关文件

- [审计报告](audit-07f2ee5-to-24b877a-and-tsec-readiness.md)
- [tsec 最小系统设计](../spec/08-tsec-minimal-system.md)
- [接口契约](../spec/01-operating-model.md)
- [轻量运行手册](../references/tsec-runbook.md)
- 代码：[`src/scheduler/attempt.ts`](../../src/scheduler/attempt.ts)、[`src/scheduler/brief.ts`](../../src/scheduler/brief.ts)、[`src/scheduler/core.ts`](../../src/scheduler/core.ts)、[`src/scheduler/cli.ts`](../../src/scheduler/cli.ts)
- 本地镜像定义：`/opt/mirrorstrike-container/container/Dockerfile.zero-prior-local` 与 `/opt/mirrorstrike-container/container/Dockerfile.zero-prior-hosted`；本地镜像 `zero-prior-local:latest`（不压缩、无 key）
