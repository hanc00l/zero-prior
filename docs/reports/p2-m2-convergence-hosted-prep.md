# P2-M2 前置：目录/配置收敛与 hosted 打包准备结果

> 日期：2026-12-31  
> 授权：用户确认“继续”，按既定顺序推进目录/配置收敛与 hosted 打包准备；本轮不操作远端靶场、不启动新 Agent 实验、不修改实验范围。  
> 范围：按 [04-project-layout.md](../spec/04-project-layout.md) 做小步目录/配置收敛；hosted 仅做打包脚手架与网关改写准备（**镜像未构建、未验证 ≤3GiB、未接入 tsec hosted**）。

## 1. 目录收敛（已完成部分）

| 旧路径 | 新路径 | 说明 |
|---|---|---|
| `src/host/kb-mounts.ts` | `src/world/kb-mounts.ts` | KB 白名单挂载 |
| `src/host/container-runner.ts` | `src/world/container.ts` | 世界装配/容器运行时（进一步拆分留待后续） |
| `src/host/round.ts` | `src/targets/local-lab-round.ts` | 靶场轮次 close→start→ready→run→close |
| `src/host/submit-server.ts` | `src/oracle/submit-gateway.ts` | submit 门卫/回执（受信侧） |
| `src/host/run-metrics.ts` | `src/metrics/derive.ts` | 只读指标派生 |
| `tests/{cases,kb-mounts,local-lab,run-metrics,quality-gates}.test.ts` | `tests/unit/` | 单测归入 `tests/unit/`；`tests/oracle/`、`tests/integration/` 不变 |
| `src/host/` | 已删除 | 无遗留引用 |
| `empty/` | 已删除 | runner 改用 `--tmpfs /opt/mirrorstrike:ro` 只读掩码（已用基础镜像验证可挂载），不再依赖空目录挂载 |

## 2. 配置拆分（已完成部分）

- 新增纯合并/校验函数 [`src/contract/run-config.ts`](../../src/contract/run-config.ts)（`mergeLocalLabRunConfig`）；
- 新增加载器 [`src/world/config.ts`](../../src/world/config.ts)（`loadLocalLabConfig`，读取目标配置与 RunConfig 并合并）；
- 配置拆分：`configs/phase0.json` → [`configs/targets/local-lab.json`](../../configs/targets/local-lab.json)（目标/KB/网络/cases）+ [`configs/runs/local-lab-default.json`](../../configs/runs/local-lab-default.json)（模型/delegation）；旧 `configs/phase0.json` 与旧样例已删除；样例改为 `configs/targets/local-lab-example.yaml` 与 `configs/runs/local-lab-default-example.yaml`；
- `src/cli/phase0.ts` 与 `src/cli/stage06.ts` 改走 `loadLocalLabConfig`；`runContainerDsh` 在未显式传 `delegation` 时读取配置（默认仍 `off`）；
- 新增单测 [`tests/unit/run-config.test.ts`](../../tests/unit/run-config.test.ts)（5 项：合并、缺字段拒绝、实际配置加载、未知 run 抛错、旧单文件已移除）。

## 3. Hosted 打包准备（脚手架，未构建）

- 新增纯函数 [`src/contract/gateway-url.ts`](../../src/contract/gateway-url.ts)（`rewriteGatewayUrl`）：local 保持原地址；hosted 幂等改写为 `http://<host>.tsecbench.gw/<path>`；新增 5 项单测 [`tests/unit/gateway-url.test.ts`](../../tests/unit/gateway-url.test.ts)；
- Supervisor [`src/supervisor/entry.ts`](../../src/supervisor/entry.ts) 支持 `ZP_RUN_MODE=hosted`：启动 DSH 前对 `DEEPSEEK_BASE_URL` 执行同一幂等改写；local 行为不变；本地 runner 增挂 `src/contract` 供导入；
- 新增 hosted 打包脚手架：[`docker/hosted/Dockerfile`](../../docker/hosted/Dockerfile) 与 [`docker/hosted/README.md`](../../docker/hosted/README.md)（构建上下文/暂存步骤、key 0600、清理、体积检查与安全边界）；
- `.gitignore` 增加 `.hosted-context/`；`check-docs`/`check-secrets` 跳过该临时目录并扫描 `Dockerfile*`；
- **未做/未验证**：镜像未实际构建、未测压缩体积（基础镜像 5.58GB 未压缩，≤3GiB 目标未验证）、未接入 tsec hosted 平台（prompt/task 传入、fresh DSH_HOME profile 初始化、submit 通道、平台 token 契约均待 P2-M4）；
- 本轮未重跑 Agent 容器实验；`--tmpfs` 掩码、`src/contract` 挂载与 `entry.ts` 导入已在基础镜像上做离线容器冒烟，但完整 local run（模型/提交/早停）的回归需下一次获批实验确认。

## 4. 验证记录

| 检查 | 结果 |
|---|---|
| `npm test` | **33/33 通过**（KB 3 + pvlbench 7 + case/Brief 3 + metrics 7 + quality gates 3 + run-config 5 + gateway 5） |
| `npm run typecheck` | 通过 |
| `npm run check` | typecheck + test + 文档链接（27 个 Markdown、228 相对链接，0 死链）+ 密钥/GT 扫描（63 文件，0 命中） |
| `npm run oracle:gate` | `ORACLE_GATE_OK`（2 阳性 + 4 阴性） |
| `node src/cli/phase0.ts health` | 只读通过：新配置加载成功，远端 `healthz` 返回 4 题（未改靶场状态） |
| 容器离线冒烟（无模型/无网络） | 按新挂载（`src/supervisor` + `src/contract` + `--tmpfs /opt/mirrorstrike:ro`）启动 `entry.ts`，按预期报 `missing prompt`（导入与挂载成功）；容器内 `/opt/mirrorstrike` 为只读 tmpfs 空目录 |
| 单文件 ≤500 行 | 通过（`src/world/container.ts` 390 行等）；`AGENTS.md` ≤200 行 |
| 远端靶场 | 本轮仅只读 health；无容器启停/重置/换 flag；本机无残留容器/防火墙链 |

## 5. 未完成与后续

- 目录收敛仍留后续项：`src/world/container.ts` 进一步拆分（bootstrap/域模块）、`src/oracle/submit-gateway.ts` 与 supervisor submit 工具边界、`src/cli/phase0.ts`/`stage06.ts` 拆分与改名、`configs/runs` 按实验阶段扩充；
- hosted 镜像实际构建/裁剪/平台对接属 P2-M4；
- P2-M2 真实靶场方案（[05-p2-m2-research-plan.md](../spec/05-p2-m2-research-plan.md)）关键项仍待用户批准（确认批 02/03 或实例级、样本/预算、H4 臂、分工观察）；批准后从 M2a 开始。
