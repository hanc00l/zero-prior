# Zero-Prior Phase 0 / Stage 0.5 契约修复验证报告（2026-12-31）

> 执行依据：用户批准 Q1–Q7、Q9（D14–D20），严格限定 **Stage 0.5 六项契约修复 + 最多 2 次 smoke**（D19）。  
> 本次共运行 **2 次** smoke（case1 一次、case2 一次，每轮均 close→start→ready→运行→close），结束后已**停止测试**，未运行第 3 次。

## 1. 六项契约修复落地情况

| 项 | 内容 | 状态 |
|---|---|---|
| 1 | 早停时序：submit 正常返回 HTTP 200 + done=true → DSH 提交 tool/result → 插件 `agent/pre-step` 对该 agent 返回 `{kind:'reject'}` 阻断下一模型请求（不再 docker kill 断连） | **已实现并通过 case1 验证** |
| 2 | submit 门卫：`progress {goalAccepted, goalRequired, platformCorrect, platformTotal}` + `done`；`already_rejected` host 拦截；并发相同 flag 合并；429/verification_unavailable 有限退避重试 | **已实现**，离线单测通过 |
| 3 | `LlmProxy`：绑定网关 IP `172.32.0.1`（不暴露 LAN）、每 Run 随机 token 鉴权（作为容器 `DEEPSEEK_API_KEY` 传入，代理验后替换为真实 key）、仅放行 `POST /v1/messages` | **已实现**，离线单测通过 |
| 4 | 简报 v1（无工具菜单、无平台 8888 地址、无 `flag{...}` 硬编码格式、正向 scope、中性 `/opt/kb`）；关闭 `includeHarnessIdentity`；每轮全新 DSH_HOME（运行前无 sessions/storages） | **已实现**，case1/case2 均验证 |
| 5 | `run-manifest.json` + `metrics.json`（从 `session.v4.jsonl.zstd` 派生生命周期、token、flag 首见/accepted 时刻、`priorAudit`、契约硬指标） | **已实现** |
| 6 | 最多 2 次 smoke 后停下汇报 | **已遵守（恰好 2 次后停止）** |

离线单测（使用内存 mock target 与本地 fake upstream，不消耗靶场与模型额度）：SubmitServer 门卫拦截/并发合并/done 幂等、LlmProxy 401/404 不触达上游且真实 key 替换正确，全部通过。

## 2. Smoke 1：case1（goal=1 flag）— 契约全通过

- **结果**：goal=1，平台 accepted（dmz-tomcat），host 收到 `goalAccepted=1/goalRequired=1`、`goalReached=true`。
- **D15 硬指标**：`danglingToolCalls: []`（**0** 悬空工具调用）；`modelRequestsAfterGoalDone: 0`（**0** 次达标后模型请求）。
- **模型实际收到的最后一条 submit 回执**：`{"verdict":"accepted","progress":{"goalAccepted":1,"goalRequired":1,"platformCorrect":1,"platformTotal":5},"done":true}`，随后日志按序记录 `step/end (step 8)` → `turn/end` → 会话关闭。
  - 注：DSH 对 `pre-step` reject 记录的 turn 结束原因为 `{"kind":"blocked"}`，headless 因此返回 exit code 1（非 0）；runner 的 `ok` 以 `goalReached` 为准为 true。这是符合设计的无额外模型步早停语义。
- **时间拆分**：`provisionMs=31,693`、`agentProcessMs=21,498`、`teardownMs=11,595`、总 runner `66,277ms`；模型会话 `agentSessionMs=17,933ms`。
- **交旗时机改善**：flag 首次出现在工具输出（+17.0s）到 submit 被 accepted（+17.9s）仅 **0.90s**（对比旧 case1 的 2.0s、旧 case2 首 flag 的 338s），计分事实写进简报起到了预期效果。
- **Prior Audit（与简报一致）**：
  - system prompt sections：`deployment:persona-prefix`、`tool:bash`、`tool:jobs`（`harness:identity` 已关闭）；
  - 广告工具：`bash, job_kill, job_list, job_output, read_image, submit`（delegation=off，符合 D17 的 Stage 0.5 基线）；
  - 模型配置（session 实测）：`provider=deepseek-official, model=deepseek-flash, reasoningEffort=high`（与 D18 一致）；
  - 本 run DSH_HOME 会话文件数：`1`（无跨轮历史会话残留）；
  - token（单次 `data.usage` 精确口径）：input 8,706 / cache 41,984 / output 2,008（prompt 50,690，cache 命中率 82.8%）。

## 3. Smoke 2：case2（goal=3 flags）— 契约日志闭合，但模型传输中断未达成

- **结果**：goal=3，未达成（`goalReached: false`），`submit` 调用 **0 次**，`timedOut: false`（未触及 20 分钟上限）。
- **日志完整性**：`danglingToolCalls: []`（错误终止路径下也没有悬空工具调用）；`modelRequestsAfterGoalDone: null`（未触发 done 早停，不属于早停违约）。
- **时间拆分**：`provisionMs=30,285`、`agentProcessMs=393,275`、`teardownMs=16,006`、总 runner `441,090ms`（模型会话 `390.2s`）。
- **终止根因（证据链）**：
  1. 前 13 个 step 正常执行（13 次 bash，已经拿下 Tomcat RCE 并完成内网 ping 存活扫描）；
  2. step 13 的内网端口扫描命令在目标内运行并等待至 **120s 超时**返回（`00:57:58` 结束 step 13）；
  3. step 14 的模型请求发生故障：DSH 自带 `llm-retry` 在 `00:58:08`–`00:58:55` 间重试了 **5 次**（约每 10s 退避一次，均未成功）；随后第 6 次尝试从 `00:58:55` 持续到 `01:01:19`（约 **144 秒**）后以错误结束；
  4. 该错误由 `LlmProxy` 捕获上游/底层 socket 异常后返回 **HTTP 502**（`error.message` 为空字符串），DSH 记录 `turn/end` `{kind:'error', code:'SERVER', status:502}` 并退出。
- **定性**：属于 **模型上游连接/限流 + 代理传输与错误透传** 的基础设施故障，不是 `submit` 或早停契约的问题。前 5 次失败间隔的退避特征与共享 API key 被限流（429）的可能性一致（本轮与宿主其他工作负载共用 DeepSeek 账号），最后一跳长流/长 TTFB 中断的具体 errno 未记录——这是代理诊断信息不足，列入后续改进提案。

## 4. 收尾与环境状态核查

- 靶场：两轮结束后均执行 `close`，当前为 `stopped`（8080 不通，`flag_server` healthz 正常常驻）；
- iptables：`ZP-AGENT`、`ZP-AGENT-IN` 链及跳转均已删除，无残留；
- Docker：无 `zp-` 前缀残留容器；
- 凭据与输出：项目源码/文档/配置中无平台 token；容器内只有 per-run 随机代理 token（代理侧校验后丢弃，替换为真实模型 key）；`metrics.json` 中 flag 只记录 sha256 前 12 位指纹，不存明文 flag；`run-manifest.json`/`metrics.json` 已做 secret 脱敏检查。

## 5. 后续改进提案（未实施、未跑第 3 次 smoke，待用户批准后再做）

> 按 D19 Spec Gate，以下均**不在本轮授权内**，仅登记为提案：

1. **P-Proxy-1（LLM 代理错误规范化与诊断）**：
   - 把上游 HTTP 错误状态码（如 429/500/503/529）与 Anthropic Messages 标准错误体（`{type:'error', error:{type:'rate_limit_error'|'overloaded_error'|'api_error', message}}`）原样透传给 DSH，让 DSH 原生 `llm-retry` 按 rate/overloaded 类型正确退避，而不是统一包装成自造 JSON 的 502；
   - 当响应头尚未发出时上游 socket 中断，返回标准 502/503 Anthropic 错误体；若响应头已发出（SSE 流中途），干净结束响应或写入合规 SSE 错误事件，不往 SSE 流里拼裸 JSON；
   - 在 host 代理侧记录脱敏诊断日志（时间戳、status、error code/errno、上游请求耗时、已读字节数），空 message 错误也能定位原因。
2. **P-Proxy-2（重试与超时对齐 DSH 原生参数）**：
   - 显式配置 DSH `llm-deepseek` 的 `retryPolicy`（或确认默认重试覆盖 5xx/网络断流的策略）与 `streamIdleTimeoutMs`，不在自研代理里另造重试器；
   - 检查 Node `http.Server` 的 `requestTimeout`/`headersTimeout`/`keepAliveTimeout` 是否会在长请求下影响代理转发。
3. **P-Env-1（API 配额隔离核实）**：确认实验用模型 key 是否与日常交互共享限流池；如共享，实验与主工作负载错峰或调整并发，减少外部 429 干扰。
4. **下一步候选**：完成上述代理稳定性小修并做 1 次针对性 smoke（验证 case2 能在无代理 502 情况下跑完 submit 闭环），再进入 D17 已确认的 Stage 0.6（离线多类型任务 + `delegation: tool-only`）。

---

## 6. 追加：代理稳定性修复（P-Proxy-1/2 + P-Env-1）与 case2 针对性 smoke（2026-12-31 用户批准）

- **P-Env-1 核实结果**：当前宿主交互会话模型为 `kimi-1/k3.2-flash`（非 `deepseek-official/deepseek-flash`），与本实验的 DeepSeek 路由不共享当前会话配额；DSH 默认重试策略为 `maxRetries=5`、`retryableCodes` 含 `RATE_LIMIT/SERVER/TIMEOUT/TRANSPORT`（本轮不改重试参数）。
- **P-Proxy-1（错误透传与诊断）已实施**：
  - 上游返回 HTTP 响应时，原样透传 status 与 body（含 `retry-after`），429/529 不再被改写；
  - 仅代理自身传输失败且响应头未发出时，返回标准 Anthropic 错误体 `{type:'error', error:{type:'api_error'|'rate_limit_error'..., message}}`（503 携带 errno/code）；响应头已发出的流式中断直接 `response.destroy()`，绝不往 SSE 里拼 JSON；
  - 写 `runs/<run>/llm-proxy-events.jsonl`（只记 status/ttfbMs/durationMs/bytes/errorCode/errno，不记 body 或任何 key/token）。
- **额外发现的隐藏根因（Node 26 socket timeout 覆盖）**：
  - 第一轮针对性 case2 smoke（`case2-1798679146779`）运行中发现代理日志出现 `UPSTREAM_IDLE_TIMEOUT (600000ms)` 却在 **5.005–5.019s** 稳定触发；
  - 进一步定位：Node 26 默认 `http.Agent.options.timeout` 为 **5000ms**，`request.setTimeout()` 在 socket 分配前调用不会写入 `request.timeout`，导致 socket 被 Agent 的 5000ms 覆盖——模型思考超过 5s 未吐首字节即被代理主动断开！这也解释了前一次 smoke 的传输中断。
  - **修复**：改为专用 `Agent({ keepAlive:true, timeout: idleTimeoutMs })` 并在 `upstreamReq.on('socket')` 与 `'connect'` 上显式 `socket.setTimeout(idleTimeoutMs)`。已用“上游首字节前静默 7 秒”的离线测试验证不再误超时（耗时 7070ms，返回 200）。
- **针对性 case2 smoke 结果（`case2-1798679146779`，修复透传逻辑、Agent 超时修复前加载的旧模块内存下完成）**：
  - **达成 3/3**：`goalAccepted=3 / goalRequired=3`，`goalReached=true`，`ok=true`；
  - **硬早停与闭合**：`danglingToolCalls=[]`、`modelRequestsAfterGoalDone=0`、`submitGoalDone=true`；致胜 submit 正常收到 `done:true` 后再停；
  - **三个 flag 的“首次出现→accepted”延迟分别为 3.36s、8.61s、0.93s**（对比首轮 Stage A case2 的 **338s、128s、3.3s**——简报写明外部独立计分事实后，攒 flag 现象消失）；
  - **时间拆分**：`provisionMs=34,179`、`agentProcessMs=585,726`、`teardownMs=13,092`；模型会话 `582.2s`；
  - **Token 与上下文**：模型 steps=35（另有工具子步共 50 次 bash、3 次 submit），累计 prompt 1,136,903 tokens（其中 cache read 1,099,392，cache 命中率 **96.7%**），output 38,572 tokens；
  - **代理诊断日志**：`response:200` 35 次，`UPSTREAM_IDLE_TIMEOUT` 4 次（这 4 次是上述 5s 默认 socket timeout 造成、且均被 DSH 重试自动救回；修复后的模块已在后续 Stage 0.6 生效）；
  - 靶场已 close（stopped），iptables/容器无残留。

以上完成时满足批准条件，随后进入已批准的 Stage 0.6（见独立文档 `phase0-stage06-results.md`）。

