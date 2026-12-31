# 本地测试靶场运维记录（Target Ops Log）

> 用途：记录对远端本地测试靶场（pvlbench，`ubuntu@192.168.52.102:/home/ubuntu/pentest-vulhub-lab`）执行的**运维动作**（启停、重置账本、换 flag、只读状态核对等）。解题/判分接触记录见 [exposure-log.md](exposure-log.md)。
> 纪律：**不写 token、flag/口令/答案明文**；只记录日期、执行方、动作、目的与脱敏结果/证据；每次 `reset/reflag/start/stop` 必记；操作前先只读确认无人占用、串行执行。
> 授权：2026-12-31 用户补充运维入口（`ssh ubuntu@192.168.52.102` 公钥免密；仓库 `/home/ubuntu/pentest-vulhub-lab`）并授权“必要时可自行运维”；边界见 [local-test-env.md](../references/local-test-env.md) §9。

| 日期 | 执行方 | 动作 | 目的/说明 | 结果/证据 |
|---|---|---|---|---|
| 2026-12-31 | host（用户授权） | 登记运维入口与授权 | 用户补充 SSH/仓库路径并授权实验需要时自行运维 | 已写入 [local-test-env.md](../references/local-test-env.md) §9、[AGENTS.md](../../AGENTS.md)、[README.md](../../README.md) |
| 2026-12-31 | host | 只读状态核对（O3 前） | 确认远端靶场空闲；O3 为本地离线重放，不触碰远端靶场/账本 | `healthz` ok；远端无容器；本机无 `zp-agent-*` 容器、无 `ZP-AGENT*` iptables 链 |
| 2026-12-31 | host | 只读状态核对（O3 后） | 确认 O3 未影响远端；记录 P2-M2 前账本基线 | pvlbench 账本：lab-01 3/5、lab-04 1/1、02/03 为 0；所有容器停止；`healthz` ok |

**待执行（需 P2-M2 批次审批）**：`pentest-vulhub-lab-01` 重置账本并重新生成 flag；`lab-02/03` 重置账本；按阶段方案执行前逐次记录。
