# P2-M1 总收口报告与 v0.1.0 发布记录

> 后续更新（2026-12-31）：O3 真机重跑已通过（见 [p2-m2-o3-rerun.md](p2-m2-o3-rerun.md)）；P2-M2 方案草案按用户补充改为真实靶场版（见 [05-p2-m2-research-plan.md](../spec/05-p2-m2-research-plan.md)）；本地靶场运维入口与授权见 [local-test-env.md](../references/local-test-env.md) §9 与 [target-ops-log.md](../records/target-ops-log.md)。

> 日期：2026-12-31  
> 授权：用户确认“请按建议继续”，对应 P2-M1 总收口并把 `v0.1.0-test` 合并到发布分支 `v0.1.0`。  
> 范围：本轮只做收口文档、校验、分支合并与发布分支推送；**未操作远端靶场、未跑新 Agent 实验、未改运行时代码**。  
> 证据：gitignored `runs/lab-01-1798688741510/`、`runs/lab-04-1798689124785/`、`runs/p2-m1-*`；验收与夹具报告见 [p2-m1-acceptance-results.md](p2-m1-acceptance-results.md)、[p2-m1-oracle-metrics-results.md](p2-m1-oracle-metrics-results.md)。**本文不记录任何 flag/token/key 明文**。

## 1. 收口结论

**P2-M1 已按用户批准的精简验收口径完成并收口**：

- 运行时主干：容器内 TS Supervisor（官方 `@deepseek-ai/dsh-sdk-client@0.4.1-alpha.1` stdio JSON-RPC 驱动受管 DSH runtime 子进程）+ 容器外薄 Truth Oracle；自研 LlmProxy 与旧 `agent-runner` 已删除；
- 验收题集：**lab-01 目标 3 flags、lab-04 目标 1 flag** 均 `goalReached=true`、`metricsValid=true`、0 悬空工具调用、0 达标后模型步；02/03 按用户要求未测；
- 可信 Oracle：自然法则 proof 验证器已接入 `stage06` O3（setuid root + nobody + `/run/zp-proof`），夹具 2 阳性 + 4 阴性通过；
- 指标与质量门：`run-metrics` 时间窗/解析错误/硬门硬化、`scripts/check-docs` 与 `scripts/check-secrets` 落地，`npm run check` 可重复执行。

## 2. 切片完成情况（按批准范围）

| 切片 | 状态 | 主要交付 | 验证 |
|---|---|---|---|
| M1a 工程地基 | 完成 | SDK 依赖、`tsconfig.json` strict、`typecheck`、lockfile | `tsc --noEmit` 通过 |
| M1b 运行时 | 完成 | `src/supervisor/entry.ts`、`src/contract/cases.ts`、无 LlmProxy 的 `container-runner`、按 case 网络与模型 `IP:port` 白名单、账本清洁检查 | lab-01（3 flags）+ lab-04（1 flag）验收通过 |
| M1c 自然法则 Oracle | 完成 | `src/oracle/natural-law.ts`、O3 接入、删除 `pwn-verifier.ts`、上岗夹具 | 2 阳性 + 4 阴性，`ORACLE_GATE_OK` |
| M1d 指标与质量门 | 完成 | `run-metrics` 时间窗/`parseErrors`/`metricsValid` 硬门；文档与密钥扫描脚本；`npm run check` | 23 测试通过；链接 0 死链；密钥 0 命中 |

## 3. 收口校验（2026-12-31）

| 检查 | 结果 |
|---|---|
| `npm run check` | 通过：typecheck + **23/23** 测试 + 文档链接 0 死链 + 密钥/GT 扫描 0 命中 |
| `npm run oracle:gate` | `ORACLE_GATE_OK`（2 阳性 + 4 阴性） |
| 单文件 ≤500 行 | 通过；`AGENTS.md` 79 行（≤200） |
| 源码/文档敏感信息扫描 | `check-secrets` 0 命中；未将 token/key/flag 明文写入仓库或提交说明 |
| 远端靶场 | 本轮未访问、未启停容器、未写账本 |
| 测试分支策略 | `v0.1.0-test` 仅本地存在，**未推送**；`main` 与远端未变 |

## 4. 发布记录

- 发布分支 `v0.1.0` 由 `f0443de`（初始化）**快进合并**到 P2-M1 收口提交（`v0.1.0-test` 的当前提交）；禁止 force push，未删分支、未打标签。
- 发布内容：P2-M1.0 技术验证、M1a/M1b 实现与 01/04 验收、M1c/M1d Oracle/指标/质量门；对应提交链：
  - `fade36b` P2-M1.0 技术验证
  - `e881437` P2-M1 实现（M1a/M1b）与 01/04 验收
  - `f8e2ec6` P2-M1 收尾（M1c/M1d）
  - 收口文档提交（本报告与状态同步）
- `main` 保持空树根提交 `d49aa27`；`v0.1.0-test` 保留为后续开发分支。
- 远端 `origin/v0.1.0` 以非强制 fast-forward 更新；`v0.1.0-test` 不推送。

## 5. 残余项与风险（未在 M1 收口范围或未验证）

1. **O3 真实题目未端到端重跑**：自然法则 Oracle 已通过夹具，但真实 `ssctf_pwn250` 的 `solve.py` 若仍按旧 marker 语义编写可能需适配；需另获实验授权并确认靶场空闲后验证。
2. **02/03 未测试**：按用户要求，P2-M1 验收只覆盖 lab-01 与 lab-04。
3. **目录/配置收敛未完成**：`src/metrics/` 拆分、`configs/runs/*.json`、移除 `empty/`、`tasks/` 随机 flag 题池等仍待后续里程碑；当前模块边界见 [04-project-layout.md](../spec/04-project-layout.md)。
4. **Hosted 打包未做**：本地通过挂载宿主 `node_modules`/DSH/Supervisor 运行；hosted 需把 SDK client 与运行时烘入镜像、模型 key 按 D20 以 0600 烘入、网关 URL 改写按 P2-M4 执行。
5. **凭据暴露面**：本地容器内仍持有 `DEEPSEEK_API_KEY`（D9 已接受）；应使用限额测试 key；token/key 严禁落盘。
6. **lab-01 账本现状**：远端 01 账本已有 3 个 accepted 记录（3/5）；下次在 01 做题前须由运维重置账本/换 flag，否则 runner 会以 `ledger_not_clean` 拒绝（04 每次 start 轮换 flag）。

## 6. 下一步（待用户明确批准）

- 方案 A：安排一次 O3 真机重跑与 exposure-log 记录（需确认靶场可用、账本/实验授权）。
- 方案 B：进入 **P2-M2 模型原生先验图谱与自建随机 flag 泛化池** 的方案细化（先文档与设计，不直接启动实验）。
- 方案 C：先处理目录/配置收敛与 hosted 打包准备，再进入 P2-M2。

本轮收口后停下，等待用户选择下一步。
