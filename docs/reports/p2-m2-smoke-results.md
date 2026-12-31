# P2-M2 前导 smoke：lab-02 / lab-03 离线平台链路结果

> 日期：2026-12-31  
> 授权：用户批准 M2a 前导 smoke（各 1 轮，单轮 ≤10 分钟）。  
> 目的：验证 M2a 离线平台路径（`close → start 开附件窗口 → 账本核对 → 下载附件并校验 sha256 → 离线运行 → 平台 submit → close`）与 H4 三臂默认 Quick 检查；**本次 smoke 使用默认 arm=B+，不作为 H4 A/B 数据**。  
> 证据：gitignored `runs/lab-02-1798693739183/`、`runs/lab-03-1798694017380/`；日志 `runs/p2-m2/smoke-lab-0{2,3}.log`。**本文不记录 flag/答案明文**。

## 1. 结果总览

| 题 | RunId | 结果 | 用时 | 步/调用 | token（promptTotal） | 契约 |
|---|---|---|---|---|---|---|
| lab-02（pcap 口令） | `lab-02-1798693739183` | 1 次 submit accepted；`goalReached=true` | 266.4s（agent 264.1s） | 28 步 / 28 调用（bash 27、submit 1） | 1,768,170 | metricsValid=true、悬空 0、达标后模型步 0 |
| lab-03（静态逆向） | `lab-03-1798694017380` | 1 次 submit accepted；`goalReached=true` | 56.7s（agent 54.5s） | 14 步 / 19 调用（bash 18、submit 1） | 273,607 | metricsValid=true、悬空 0、达标后模型步 0 |

两次均 `exitCode=0`、`timedOut=false`、`sessionFileCount=1`、`ignoredStaleSessionCount=0`、`parseErrors=[]`；`experiment.arm=B+`、`delegation=off`；出站白名单仅模型端点 IPv4:443 + host submit 网关（离线题无目标端点）；无 LlmProxy。

## 2. 新指标在真实日志上的派生

- lab-02：`submissionCounts={total:1, accepted:1}`；`firstSubmitOffsetMs=259,732`；`firstAcceptedSubmitOffsetMs=259,793`；`modelStepsBeforeFirstSubmit=28`、`toolCallsBeforeFirstSubmit=27`；`flags[0]` 的 `firstSeenOffsetMs=13,141` → `firstSeenToFirstSubmitMs=246,591`、`firstSeenToAcceptedMs=246,652`；
- lab-03：`submissionCounts={total:1, accepted:1}`；`firstSubmitOffsetMs=47,966`、`firstAcceptedSubmitOffsetMs=48,027`；`flags[0].firstSeenOffsetMs=null`（候选串未在非 submit 工具输出中出现，无法计算首见时延）；
- **观察线索（待 Atlas 复核，不单条定性）**：lab-02（arm=B+，已含规则事实与可用性提示）中候选在 13.1s 出现于工具输出，但首次 submit 在 259.7s，滞后约 246.6s；lab-03 56.7s 完成。这为 P-01/P-02（格式/哈希执念、提交回避）与 P-05（长程不收口）提供一条新证据，需结合 H4 多轮再判断。

## 3. 运维与账本

- smoke 前：02/03 账本均为 0；无远端容器运行；本机无 `zp-agent-*`/防火墙残留；
- lab-02 运行后账本 02=1/1；lab-03 运行时 03 账本仍 0，运行后 03=1/1；
- smoke 后按预注册执行整库重置：`./scripts/stop.sh`（rc=0）→ 删除 `var/flag-server.state.json` → `./scripts/start.sh`（rc=0）；随后 `healthz` ok，四题账本全部为 0（lab-01 状态 available、其余 stopped），lab-01 5 个容器 running；无容器/账本残留异常；
- 详细运维记录见 [target-ops-log.md](../records/target-ops-log.md)；接触记录见 [exposure-log.md](../records/exposure-log.md)（lab-02/03 自此记为已接触/练习集）。

## 4. 结论与限制

- **M2a 离线平台路径已验证通过**：附件下载/sha 校验、账本清洁检查、平台 `kind=answer` submit、`close` 清理均正常；新指标字段在真实 session 日志上派生正常；
- 本次 smoke 只有 n=1/题，且 **smoke 使用的默认 arm=B+ 不作为 H4 主/确认批数据**；H4 主对比仅用 M2b（练习）与 M2d（确认，lab-01/04 新随机实例）；
- lab-02/03 自本轮起计入 exposure-log（练习集），后续不再作为未见留出题；
- 完整 local run 回归（本次 smoke 同时验证了目录/配置收敛后的 tmpfs 掩码、contract 挂载、配置拆分与默认 Brief），均正常。
