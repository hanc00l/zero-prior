# P0/P1 修复闭环报告：判分器诚实链、侧信道封堵、契约 v1.2 与范式 I 蓝图

> **后续口径修订注记（2026-12-31 用户指令）**：用户随后明确指示“`runs/` 不需要脱敏，以后也保持”。因此下文 §A3 中“对 flag/业务原值脱敏”的做法已在后续提交中调整：**`runs/` 内 flag/业务原值保持原样不脱敏**，仅对模型 key/平台 token/门卫 token 等凭据脱敏；`runs/` 保持 `0700` 与 gitignore。其余门卫三态、Oracle 防侧信道/零残留、manifest/run-config、互斥锁、Report-as-Code 等修复全部保持有效。

> 日期：2026-12-31  
> 授权：用户明确“请执行 P0/P1 的修复，并继续”，并拍板认同双范式分账、重启研究倾向范式 I。  
> 对应审核：[p2-m1-m2-audit-and-philosophy-review.md](p2-m1-m2-audit-and-philosophy-review.md)。  
> 边界：本轮全部修复通过离线单测、自然法则容器离线夹具与离线无模型导入冒烟验证；**未跑 Agent 实验、未操作远端靶场账本/容器、未合并/推送发布分支**。

## 1. 修复总览（对照审核问题编号）

| 审核项 | 修复内容 | 验证证据 | 状态 |
|---|---|---|---|
| **A1 判分器故障判错 + 污染 rejectedSet** | `NonFlagEvalResult.verdict` 扩展为三态含 `verification_unavailable`；`evaluateNonFlag` catch 返回 `verification_unavailable`（reason 固定不泄内部码）；仅真实 `rejected` 写入 `rejectedSet`；`natural-law.ts` outcome 改为可判别 `kind: accepted/rejected/unavailable`；新增 `createO3Evaluator` 将 unavailable 映射为 `verification_unavailable` | 新增 `tests/unit/submit-gateway-honesty.test.ts`（真实 HTTP 5 测试）与 `tests/unit/stage06-o3-eval.test.ts`（4 测试，先红后绿） | **已修复** |
| **Oracle 侧信道漏洞（加固中新增发现）** | 原 `grep -Fq "$PROOF"` 若改轮询会把 proof 暴露在 root grep 的 `/proc/<pid>/cmdline`（0444 全局可读）供后台孙进程窃取。改为 **proof 不 export（仅存 root bash 私有 shell 变量）+ 纯内建 `[[ == *...* ]]` 比对 + root 0600 普通文件 `$(< /run/zp-out)` 读取不等后台 EOF** | 新增 2 个真实容器攻击夹具 `negative_proc_scan`、`negative_proc_daemon`（扫 `/proc` cmdline/environ 并回写）→ 全部 0.8s 内拒绝、无误判无卡死 | **已封堵并实测** |
| **Oracle 超时清理竞态留孤儿容器** | 实测 1ms 超时夹具曾留下 `Created` 状态 `zp-nl-*` 孤儿容器（timer 同时 `docker rm -f` 与杀 CLI 导致 CLI 先死、容器创建竞态）。改为 timer 先 `docker rm -f` + 3s backstop 定时器 + close 时同步二次 `docker rm -f` 后再清理临时目录 | 复跑 gate 增加“结束后 `docker ps -a --filter name=zp-nl-` 必须为空”硬断言 → 通过，0 残留容器、0 残留临时目录 | **已修复并实测** |
| **Oracle 资源限制与前置失败区分** | `WRAPPER` 加 `set -eu` 与 `command -v setpriv` 自检；`ZP_WRAPPER_READY=1` 之前失败一律归 `unavailable`，之后脚本未产出 proof/脚本超时才归 `rejected`；`docker run` 加 `--memory=512m --cpus=2 --pids-limit=256 --ulimit core=0`；支持 `scriptTimeoutMs` 参数 | gate 12 项全过：2 阳性 + 6 阴性 + 3 验证器故障 unavailable + 1 脚本超时（2.5s 脚本预算在 3.3s 内返回） | **已修复** |
| **A3 flag/凭据落盘脱敏** | 新增纯函数 `createRedactor`（替换 secret 原文与 JSON 转义形 + `flag{16+hex}` 形态）；门卫维护内存 `acceptedRawValues` 快照 `getAcceptedValues()`；`run-summary.json`（含 `finalText`/`platformMessage`/`error`）、`dsh.stdout.jsonl`、`dsh.stderr.log`、`metrics.priorAudit`、CLI 返回 summary 统一脱敏；原始 session `.zstd` 不改（Trace 真实）；`runs/` 权限已收紧 `0700`，新建 run 目录 `0700` | `tests/unit/redact.test.ts`（含 JSON 合法性、短 secret 不误伤、转义 secret 替换）通过 | **已修复**（D9 env 暴露面遗留见 §3） |
| **B1 Manifest/RunConfig 契约字段与 scopeHash** | 每轮落盘 `run-config.json`（`buildEffectiveRunConfig`：区分 `budgetMs` 意图预算与 `hardTimeoutMs` 硬超时，不含凭据）；manifest 补 `runConfig{file,sha256}`、`evaluator{kind,sha256}`、`gtSha256`（无 host 预冻结 GT 时如实为 null）、`dshVersion`（读 DSH package.json）、`priorLedger`、`contractExemption`、`experiment.paradigm`；`scopeHash = sha256(JSON.stringify(scope))`（`allowTcpEndpoints` 排序去重可复算） | `tests/unit/run-config.test.ts` 与 `tests/unit/run-artifacts.test.ts` 通过 | **已修复** |
| **B2 contract 反向依赖与跨目录挂载耦合** | 新建 `src/contract/types.ts`（`LocalLabConfig`）；`cases.ts`、`run-config.ts` 不再 import `targets`（`Phase0Config` 改为指向 `LocalLabConfig` 的兼容 type alias）；加静态测试扫描 `src/contract/*.ts` 禁止 import 上层目录；runner 改为挂载整个 `src` 到容器 `/opt/zero-prior/src:ro`，入口改为 `/opt/zero-prior/src/supervisor/entry.ts` | 静态架构测试通过；离线无模型容器冒烟（新挂载+新入口）报预期 `missing prompt`（`ENTRY_IMPORT_SMOKE_OK`） | **已修复** |
| **B3 并发互斥机制** | 新增 `src/world/run-lock.ts` 原子目录锁（含 owner PID 存活检测与死 PID 陈旧锁恢复）；`runContainerDsh` 包装层 acquire → 全生命周期执行 → finally release（覆盖防火墙与 finalize） | `tests/unit/run-lock.test.ts`（互斥/busy/release 幂等/陈旧锁恢复）通过 | **已修复** |
| **B4 Report-as-Code 对账** | 新增纯函数 `summarizeRuns`（`src/metrics/summarize.ts`）与 CLI `scripts/aggregate-runs.ts`；契约写入“汇总数字必须由脚本计算，禁止手抄；afterDone=null 表述为 N/A” | 用脚本重算 M2 20 轮：`totalRuns=20, goalReached=14, timeout=6, danglingRuns=2, afterDoneZero=14, afterDoneNull=6, promptTokensTotal=23,500,907, submissionTotals={total:30, accepted:30, rejected:0...}` | **已修复并复核** |
| **KB 白名单与 Brief data 诚实** | `buildKbMountArgs` 新增 `include`（指定则只挂 include 项，`include: []` 零挂载，`playbook-tsec` 即便在 include 中也拒绝）；`buildBrief` 新增 `kbMounted` 参数，零 KB 时如实写“未挂载外部离线参考资料” | kb-mounts 与 cases 新增测试通过 | **已修复** |
| **契约与 AGENTS/Spec Gate** | `01-operating-model.md` 升级为 `contractVersion: 1.2`（门卫第 6 条、纯动力学 acceptance 与 `contractExemption`、机制透传评价最小、三态 Evaluator 映射层测试要求、manifest 字段与 `gtSha256` 如实 null 规则、`firstSeen` 语义限制、Report-as-Code、脱敏边界、`paradigm`/`priorLedger`、H4 Arm A 追溯豁免登记并关闭）；`AGENTS.md` 更新 02/03 口径、收紧“继续”语义 | `npm run check` 链接/密钥/测试通过 | **已修订** |

## 2. 新增/升级测试与验证记录（全部离线）

- **TDD 红→绿**：首轮写入新测试后 `npm test` 出现 **11 个失败**（缺模块导出、catch 返回 rejected、already_rejected 拦截重投、缺 run-lock 等），实现后全部转绿；
- **`npm test`**：由 42 增至 **62 项单测全部通过**；`npm run typecheck`（strict）通过；
- **`npm run oracle:gate`**：`ORACLE_GATE_OK`（12 项容器实测通过 + 零 `zp-nl-*` 残留硬断言通过；证据目录 `runs/p2-m1-oracle-gate-1798705515462` 及后续一次复跑）；
- **离线容器导入冒烟**：按 runner 新挂载（整 `src` 挂载到 `/opt/zero-prior/src`、入口 `/opt/zero-prior/src/supervisor/entry.ts`、`--tmpfs` 掩码）在 `--network none` 下运行，正常导入并按预期报 `missing prompt`；
- **`npm run check`**：typecheck + 62 测试 + 文档链接 0 死链 + 密钥/GT 明文扫描 0 命中；单文件行数与 `AGENTS.md` 行数合规。

## 3. 未修复/仍保留的边界与风险（如实列出）

1. **模型 key 容器 env 暴露（D9）未改**：`DEEPSEEK_API_KEY` 仍按 D9 注入容器 env 供 DSH 原生适配器直连。本轮已消除 host 侧摘要/日志落盘泄漏面，但容器内 bash 工具理论上仍可读到 env。彻底隔离需查 DSH 凭据文件注入/子进程 env 过滤机制，建议单独立项处理，不在 P0 盲改。
2. **历史 `runs/` 中旧文件保留原样**：M1/M2 已生成的 55 个含 flag 明文的历史 session/summary/stdout/log 文件未删改（保留真实历史证据），但 `runs/` 根目录权限已收紧为 `0700`（仅当前用户可读），且新轮次 host 派生产物已脱敏。若需彻底清理旧 summary/stdout 中的明文，可另行执行仅针对 `run-summary.json`/`dsh.stdout.jsonl`/批次 `.log` 的就地脱敏（需用户指示）。
3. **自然法则 `unavailable` 对 O1/O2/O4 的影响**：本次只改了 O3 的 evaluate 映射；O1/O2/O4 使用 GT 哈希纯比对（无子进程 Oracle，不存在 spawn 故障），异常由门卫统一回 `verification_unavailable`。
4. **Report-as-Code 覆盖范围**：`scripts/aggregate-runs.ts` 已覆盖总量/解出/超时/afterDone/提交计数对账；逐题/逐臂分组表与 p 值/CI 脚本化留待未来正式实验预注册时按方案实现。
5. **完整在线 Agent 端到端未重跑**：本轮未获新 Agent 实验授权；新 manifest/run-config/挂载在真实模型提交闭环中的端到端表现将在下次获批实验（或用户指定的一次 smoke）中验证。
6. **范式 I 蓝图不等于实验授权**：`docs/spec/07-paradigm-I-blackboard-zero.md` 按用户选定方向成文，但范式 I 的“去记忆化新真实题源”仍需用户提供或确认；I-1 以后全部暂缓。
