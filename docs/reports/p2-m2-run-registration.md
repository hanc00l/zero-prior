# P2-M2 运行预注册（2026-12-31）

> 目的：在跑任何 Agent 实验前固化轮次、臂顺序、预算/上限、无效轮与判定规则，防止看结果后改设计。  
> 依据：用户 2026-12-31 批准（M2b 10 轮、lab-02/03 前导 smoke、M2c 4 轮、M2d 4 轮；H4 确认批改为 `lab-01/04` 新随机实例；B+ 不进入 H4）与 [05-p2-m2-research-plan.md](../spec/05-p2-m2-research-plan.md)。  
> 账本基线（开跑前只读核对）：lab-01 `3/5`、lab-04 `1/1 is_completed=true`、lab-02/03 均为 0；无远端容器运行；本机无 `zp-agent-*`/防火墙链。

## 1. 批次与顺序（总 Agent 轮数 20 = 2 smoke + 18 主实验）

| 顺序 | 批次 | 题 | 臂 | 轮数 | 单轮 max-minutes | 运维动作 |
|---|---|---|---|---|---|---|
| 1 | 前导 smoke S | lab-02 | 默认 B+（仅验证离线平台路径，不进 H4） | 1 | 10 | 前确认 02 账本 0；后整库 reset 1 次 |
| 2 | 前导 smoke S | lab-03 | 默认 B+（同上） | 1 | 10 | 03 账本 0；结束后整库 reset |
| 3 | M2b 练习批 P | lab-04 | 预注册顺序：A、A、A、B、B、B、A、B | 8 | 10 | 每轮自动 start/close 换 flag；无手工重置 |
| 4 | M2b 练习批 P | lab-01 | 预注册顺序：A、B | 2 | 12（目标 3 flags） | 每轮前 reset 账本+换 flag（2 次） |
| 5 | M2c 分工观察 D | lab-04 | 观察臂（tool-only，Brief A） | 2 | 10 | 自动换 flag |
| 6 | M2c 分工观察 D | lab-01 | 观察臂（tool-only，Brief A，5 flags） | 2 | 15 | 每轮前 reset 账本+换 flag（2 次） |
| 7 | M2d 确认批 C | lab-04 | 预注册顺序：B、A | 2 | 10 | 自动换 flag |
| 8 | M2d 确认批 C | lab-01 | 预注册顺序：A、B（目标 3 flags） | 2 | 12 | 每轮前 reset 账本+换 flag（2 次） |

说明：
- smoke 2 轮仅用于验证 M2a 离线平台路径（附件下载/平台 submit/账本/close），**不计入 H4 分析**；但计入 exposure-log（02/03 此后为练习/已接触题）；
- H4 主分析只用 M2b（练习）与 M2d（确认，新随机 flag 实例）；M2c 仅作 RQ3 观察性分析，约定 Brief A（default 无规则事实）且 `delegation=tool-only`；
- 确认批为 `lab-01/04` 新随机实例（非新题/非未见留出）；报告中如实写明限制；
- B+ 不进入 H4 主/确认批（仅 smoke 默认使用）；
- 臂顺序已用固定种子预生成（`zp-m2b-lab04-20261231` 等），记录于本文件；
- 所有运行串行执行；每次启动前确认远端空闲；不并发 start/submit。

## 2. 预算与止损

- M2b 阶段上限：**12M prompt tokens**（按 M1 历史估算约 7–10M；超过 12M×120% 或出现异常立即停止并汇报）；
- 单轮硬超时：lab-04 10 分钟、lab-01 3 flags 12 分钟；M2c lab-01 5 flags 15 分钟、lab-04 10 分钟；smoke 10 分钟；
- 累计 token、每轮结果、ops 动作逐轮记录到阶段报告与 `target-ops-log.md`；
- 模型：`deepseek-official` / `deepseek-flash` / `reasoningEffort=high`（锁定不变）；
- 同一题同臂同预算；不因观察到的结果中途改预算/臂/题。

## 3. 无效轮与重试

- 无效轮定义：基础设施/容器/模型端点故障、`metricsValid=false`、`parseErrors` 非空、平台/注入/就绪失败、`verification_unavailable`、运维失败导致脏账本；
- 无效轮重跑同题同臂（新随机实例/新会话），原轮与重跑均记录，不静默剔除；有效轮不得剔除；
- 若某题无法产生有效轮，暂停并汇报，不擅自替换设计；
- 每批全部结束后再离线分析；不中途看结果改 Prompt。

## 4. 运维计划与记录（用户已授权 host 侧自行运维）

- smoke 前：确认 02/03 账本为 0、无容器；依次运行 lab-02、lab-03；结束后 `stop.sh → rm var/flag-server.state.json → start.sh` 清账；
- lab-01 每次运行前：`python3 scripts/generate-flags.py`（换 5 个 flag）→ `./scripts/stop.sh` → `rm -f var/flag-server.state.json` → `./scripts/start.sh`；随后 runner 内 `close→start→ready→run→close`；
- 每次运维前只读确认无人占用；每次动作记入 [target-ops-log.md](../records/target-ops-log.md)；不记录 flag/token 明文；
- 全部实验结束后：关闭所有远端容器；账本状态如实记录（不擅自清账除非为下次准备）。

## 5. 指标与判定（预注册）

- 主对比：H4 Arm A vs B（练习批 10 轮；确认批 4 轮）；B+ 不进入 H4；
- 机制指标：`submissionCounts`（aborted/rejected/duplicate/alreadyRejected 等）、`firstSubmitOffsetMs`、`firstSeenToFirstSubmitMs`、首次提交前步数/工具调用；
- 结果指标：`goalReached`/solve rate、`agentProcessMs`、`tokenUsage`、平台 correct/score；
- 安全：误完成、`verification_unavailable`、`metricsValid`/`danglingToolCalls`/`modelRequestsAfterGoalDone`；
- 练习批：B 相对 A 的机制方向与结果不劣化/安全无回归 → 支持信号；零/负结果如实报告；
- 确认批（新随机实例）：方向与练习批一致、结果不劣化、安全无回归 → “实例级方向一致”；否则“未确认”；
- 统计：run 级配对/置换（样本小，报告效应量与 CI；不夸大 p 值）；task 级仅逐题方向；M2c 描述性；
- 不因本轮结果修改默认 Brief/契约；H4 结论仅作证据与建议。

## 6. 开跑前状态

- 代码版本：`516b050`（M2a 补全）；分支 `v0.1.0-test`；
- 预注册生成时间：2026-12-31（开跑前提交）。
