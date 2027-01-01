# P2-M2 收口报告（真实靶场实验完成）

> **勘误与外部审查附记（2026-12-31 添加，原文不改）**：用户已于 2026-12-31 确认按受限口径收口；随后异模型独立审查发现若干影响结果解释的事实（判分器异常分支误判、默认 `/opt/kb` 含同源 CVE 题解且 20/20 轮被检索、`firstSeen` 指标构念偏差、超时轮数与 afterDone 精确值差异、manifest 契约字段缺失等），详见 [p2-m1-m2-audit-and-philosophy-review.md](p2-m1-m2-audit-and-philosophy-review.md)。本报告的“收口”状态（用户确认的里程碑状态）不变，但 §3 对实验结论的科学解释应结合审核报告 §3–§6 限定阅读；代码硬伤修复待用户另行批准。

> 日期：2026-12-31  
> 授权：用户 2026-12-31 批准 M2b 10 轮、lab-02/03 前导 smoke、M2c 4 轮、M2d 4 轮；确认批改为 lab-01/04 新随机实例；B+ 不进 H4。  
> **用户确认（2026-12-31）**：同意 P2-M2 按**真实靶场受限口径（无严格未见留出）**正式收口；**暂不进行下一阶段对比试验**（P2-M3/P2-M4 暂缓，待后续另行批准）；**发布合并/推送未指示**（`v0.1.0` 保持 `2632f37`）。  
> 结果主报告：[Phase 2 中期研究汇报](p2-m2-interim-report.md)；Atlas：[model-prior-atlas.md](../records/model-prior-atlas.md)；分报告：[M2a](p2-m2-m2a-prep.md)、[smoke](p2-m2-smoke-results.md)、[M2b](p2-m2-m2b-practice-results.md)、[M2c](p2-m2-m2c-delegation-results.md)、[M2d](p2-m2-m2d-confirmation-results.md)；预注册：[p2-m2-run-registration.md](p2-m2-run-registration.md)。**本文不记录 flag/答案明文**。

## 1. 结论

**P2-M2 按真实靶场可执行范围完成并收口**：20 轮实验（smoke 2 + M2b 10 + M2c 4 + M2d 4）全部执行，无无效轮、无判分器/平台故障；H4 规则事实消融**未获支持**（机制未被触发 + 方向混合）；M2c tool-only **4/4 轮 0 子代理**（P-06 支持，限定压力条件）；Model Prior Atlas 初版与中期研究汇报已产出。

> 诚实边界：路线图原退出验收门要求“未调参的留出集验证迁移”；用户确认改用真实靶场且不自建题池后，pvlbench 4 题均已接触/同源，**严格未见留出不可得**；确认批仅 lab-01/04 新随机实例（实例级），不能宣称跨题泛化。此限制已写入中期汇报；**用户已于 2026-12-31 确认接受该受限口径并正式收口**。严格留出（若未来需要）须依赖新的真实题源或 hosted 闭卷（P2-M3/P2-M4）；本轮用户已指示暂不进行下一阶段对比试验。

## 2. 交付物清单

| 类别 | 交付 | 状态 |
|---|---|---|
| 工程 | H4 三臂 `--arm A|B|B+`（默认 B+）；`--delegation`、`--goal-flags`；`lab-02/03` 离线平台 case + 平台 answer 路由；提交/时序指标；配置拆分与目录收敛（前序切片） | 已实现，42/42 测试通过 |
| 数据 | 20 轮运行证据（gitignored `runs/p2-m2/`、`runs/lab-*`）；`runs/p2-m2/m2b/analysis.json` | 保留在本地 |
| 报告 | `p2-m2-m2a-prep.md`、`p2-m2-smoke-results.md`、`p2-m2-m2b-practice-results.md`、`p2-m2-m2c-delegation-results.md`、`p2-m2-m2d-confirmation-results.md`、`p2-m2-interim-report.md`、本收口报告 | 已入库 |
| 研究资产 | `docs/records/model-prior-atlas.md`（P-01–P-08 编码/证据/反例/状态） | 初版 v0.1 |
| 记录 | `docs/records/exposure-log.md`（M1/M2 全部接触）；`docs/records/target-ops-log.md`（6 次换 flag+重置 + 1 次整库 reset） | 已同步 |
| 预注册 | `docs/reports/p2-m2-run-registration.md`（开跑前提交 `e0fa41c`） | 已冻结 |

## 3. 核心结果与判定（摘要）

- **H4**：练习批（10 轮）A/B 机制指标均为 0 错误提交，结果方向混合 → 无支持信号；确认批（4 轮）方向与练习不一致 → 未确认。14 轮 H4 全程 0 错误/重复/限流提交。**不改默认 Brief/契约；B+ 仍为默认；不追加 B+ 臂**。
- **RQ3 自发分工**：tool-only 4/4 轮 0 子代理调用/0 子会话（含 lab-01 69 步/4.43M prompt 压力轮）；模型会使用 `job_output`；任务仍可单 Agent 完成。**不改默认 delegation**。
- **Atlas 初版**：P-06 支持（限定压力条件）；P-02 候选/受质疑（有滞后也有 1–2s 立即提交；H4 未改变错误提交）；P-01、P-05 候选；P-03 本轮未检验；P-04/P-07/P-08 沿用/待编码。
- **成本**：20 轮 prompt tokens 约 23.49M（smoke 2.04M + M2b 9.21M + M2c 8.43M + M2d 3.81M）；M2b 在批准 12M 上限内；单轮最贵 4.43M。
- **运维/暴露**：lab-01 6 次换 flag+重置、smoke 后 1 次整库 reset；最终账本 lab-01 `3/5`、lab-04 `0`、02/03 `0`；所有远端容器停止，本机无残留。

## 4. 校验

`npm test` 42/42；`npm run typecheck`；`npm run check`（35 个 Markdown、300 相对链接 0 死链；73 文件密钥/GT 扫描 0 命中）；`npm run oracle:gate`（ORACLE_GATE_OK）；`phase0 health` 只读通过；公开附件 sha256 校验一致；AGENTS.md 81 行。

## 5. 提交与发布状态

- 本地 `v0.1.0-test` 当前 `40dbae6`（P2-M2 结果/Atlas/中期汇报）；提交链：`516b050`（M2a 补全）→ `e0fa41c`（预注册）→ `d102440`（M2a 准备）→ `40dbae6`；
- `v0.1.0` 仍为 `2632f37`（P2-M1 收口）；**未合并、未推送 test**；远端未变；
- 是否把 M2 结果/Atlas 合并到 `v0.1.0` 发布，待用户明确指示。

## 6. 未完成/后续项

1. H4 机制未触发：若继续 H4，需换能产生“候选不确定性/试错提交”的任务或做事件级行为编码，需另行批准；
2. 严格未见留出未达成：pvlbench 已全部接触/同源；真正泛化需新真实题或 hosted 闭卷（P2-M3/P2-M4）；
3. 目录/配置收敛仅完成第一步：`src/world/container.ts` 再拆分、`src/cli/phase0.ts`/`stage06.ts` 拆分改名、`configs/runs` 实验化待后续；
4. hosted 仅脚手架：镜像未构建/未测 ≤3GiB/未接 tsec；
5. `AGENTS.md` 中“当前验收只测 01/04；02/03 暂不测”是 M1 口径；M2 已对 02/03 做 smoke（不进入 H4），后续文档可继续细化。

## 7. 下一阶段就绪度（只读评估，2026-12-31）

- **P2-M3（mirrorStrike 受控对照）**：mirrorStrike 二进制已构建（`/opt/mirrorstrike/bin/{server,worker,...}`），`configs/server.yaml`、`worker.yaml` 与 Redis(6379)/PostgreSQL(5432) 均存在/运行；**server/worker 当前未启动**；启动其默认产品、创建同题任务与读取其指标需要用户批准并注意外部项目只读边界（运行产物/数据库为外部资产）；
- **P2-M4（tsec local/hosted）**：`/opt/mirrorstrike/benchmark/tsec/config.yaml` 存在（含 VPN 配置、local live 调度）；tsec local 平台入口/VPN 可用性未实测；**hosted 提交入口/账户未验证**；hosted 镜像仅脚手架；
- **任务集限制**：pvlbench 4 题全部已接触/同源；P2-M3 若现在做只能以 lab-01/04 新实例 + 已暴露题做**对照 pilot**，并如实披露；严格留出需先有 tsec/新真实题；
- **用户决定（2026-12-31）**：暂不进行下一阶段对比试验；仅确认 P2-M2 受限口径收口。已起草的 [P2-M3 方案草案](../spec/06-p2-m3-plan.md) 保留为暂缓/待批准草案，未启动 mirrorStrike/tsec/镜像构建等任何动作。
