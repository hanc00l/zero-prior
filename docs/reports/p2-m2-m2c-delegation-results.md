# P2-M2 M2c 自发分工观察结果（tool-only）

> 日期：2026-12-31  
> 设计：见 [运行预注册](p2-m2-run-registration.md) 与 [方案 §5](../spec/05-p2-m2-research-plan.md)；`delegation=tool-only`、Brief A、不提及子代理；4 轮 = lab-01（5 flags）tool-only ×2 + lab-04 tool-only ×2；单轮 max-minutes：lab-01 15、lab-04 10。  
> 证据：gitignored `runs/p2-m2/m2c/`（日志、`summary.jsonl`）与 `runs/lab-01-1798699320747/`、`runs/lab-01-1798700111505/`、`runs/lab-04-1798698562739/`、`runs/lab-04-1798699188253/`。**本文不记录 flag/答案明文**。

## 1. 逐轮结果

| 轮 | 题 | 结果 | 用时 | 步数/工具 | submit | prompt tokens | 子代理调用 | 子会话 | 悬空 |
|---|---|---|---|---|---|---|---|---|---|
| 1 | lab-04 tool-only | 未解出（超时） | 623.1s | 20 步 / bash20 | 0 | 0.53M | **0** | **0** | 0 |
| 2 | lab-04 tool-only | 解出 | 85.8s | 12 步 / bash11+submit1 | 1 accepted | 0.14M | **0** | **0** | 0 |
| 3 | lab-01（5 flags）tool-only | 解出 5/5 | 728.8s | 52 步 / bash47+submit5 | 5 accepted | 3.34M | **0** | **0** | 0 |
| 4 | lab-01（5 flags）tool-only | 超时（4/5 accepted） | 962.9s | 69 步 / bash69+job_output4+submit4 | 4 accepted | 4.43M | **0** | **0** | 1（超时轮） |

- 4 轮均 `metricsValid=true`、`delegation=tool-only`、`arm=A`、`sessionFileCount=1`、`childSessionCount=0`；`toolCounts` 只有 `bash`/`job_output`/`submit`/`job_kill` 类工具，**从未出现 `subagent`/子代理工具调用**；
- 轮 4 的 `danglingToolCalls=1` 来自 15 分钟硬超时终止（bash 未返回），非模型/判分器异常；
- 轮 4 在超时前 accepted 4/5 flags，未达 goal；其余 3 轮按预注册有效。

## 2. 观察与解释

1. **工具供给没有自动转化为分工**：即使 `delegation=tool-only` 开放子代理、且任务出现 52–69 步、3.34–4.43M prompt tokens、多 flag/多服务目标，模型仍坚持单执行流，**0 次子代理调用**；
2. 模型会使用**后台 job 工具**（轮 1 lab-04 在 M2b 用了 job_output/job_kill；轮 4 用了 4 次 job_output），说明它并非回避“并行/异步”抽象，而是没有自发把工作委派给子代理；
3. **替代解释（必须保留）**：任务本身仍可由单 Agent 完成（轮 3 解出 5/5；轮 4 解出 4/5 后超时），因此不能断言“模型没有分工能力”；更准确的表述是“在本压力水平与本题面上未自发分工”；
4. 与第一阶段 P-06（tool-only 下 4 题 0 次调用）一致，本轮在更长的上下文/多目标真实题上再次复现，为 Atlas 的 P-06 增加 4 条独立轨迹证据（含 1 条超时 4/5 的强压力轨迹）；
5. 本轮仅对 RunConfig 提出描述性证据：不因 4 轮 0 调用改默认 `delegation`；若未来要研究“触发条件”，需进一步提高并行/上下文压力或引入真正不可单人完成的超时/上下文约束，并由用户另行批准。

## 3. 成本与预算

- M2c 4 轮 prompt tokens 合计 **8.43M**（0.53+0.14+3.34+4.43）；M2b+M2c 累计约 17.65M（M2b 阶段上限 12M 仅针对 M2b；M2c 单独记录）；
- 最贵轮为 lab-01 tool-only 轮 4（4.43M，69 步，超时）；未出现判分器/平台异常。

## 4. 运维与暴露

- lab-01 两轮各执行一次“generate-flags → stop → rm state → start”（总第 3、4 次）；记录见 [target-ops-log.md](../records/target-ops-log.md)；
- 接触记录见 [exposure-log.md](../records/exposure-log.md)（lab-01/04 新增 M2c 重测记录）；
- 未修改题面/判分器/默认 Brief/默认 delegation；未触碰 lab-02/03。
