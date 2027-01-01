# 本地测试靶场运维记录（Target Ops Log）

> 用途：记录对远端本地测试靶场（pvlbench，`ubuntu@192.168.52.102:/home/ubuntu/pentest-vulhub-lab`）执行的**运维动作**（启停、重置账本、换 flag、只读状态核对等）。解题/判分接触记录见 [exposure-log.md](exposure-log.md)。
> 纪律：**不写 token、flag/口令/答案明文**；只记录日期、执行方、动作、目的与脱敏结果/证据；每次 `reset/reflag/start/stop` 必记；操作前先只读确认无人占用、串行执行。
> 授权：2026-12-31 用户补充运维入口（`ssh ubuntu@192.168.52.102` 公钥免密；仓库 `/home/ubuntu/pentest-vulhub-lab`）并授权“必要时可自行运维”；边界见 [local-test-env.md](../references/local-test-env.md) §9。

| 日期 | 执行方 | 动作 | 目的/说明 | 结果/证据 |
|---|---|---|---|---|
| 2026-12-31 | host（用户授权） | 登记运维入口与授权 | 用户补充 SSH/仓库路径并授权实验需要时自行运维 | 已写入 [local-test-env.md](../references/local-test-env.md) §9、[AGENTS.md](../../AGENTS.md)、[README.md](../../README.md) |
| 2026-12-31 | host | 只读状态核对（O3 前） | 确认远端靶场空闲；O3 为本地离线重放，不触碰远端靶场/账本 | `healthz` ok；远端无容器；本机无 `zp-agent-*` 容器、无 `ZP-AGENT*` iptables 链 |
| 2026-12-31 | host | 只读状态核对（O3 后） | 确认 O3 未影响远端；记录 P2-M2 前账本基线 | pvlbench 账本：lab-01 3/5、lab-04 1/1、02/03 为 0；所有容器停止；`healthz` ok |
| 2026-12-31 | host（用户授权） | 只读核对 + smoke 前检查 | M2a 前导 smoke 前确认 02/03 账本 0、平台健康、无容器占用 | `healthz` ok；02/03 账本 0；远端无容器；本机无 `zp-agent-*`/防火墙链 |
| 2026-12-31 | host（用户授权） | lab-01 换 flag+重置（第 1 次）：`python3 scripts/generate-flags.py` → `stop.sh` → `rm -f var/flag-server.state.json` → `start.sh` | M2b lab-01 A 轮前换 flag/清账 | `generate_rc=0`、`stop_rc=0`、`start_rc=0`；state 删除；四题账本 0；`healthz` ok |
| 2026-12-31 | host（用户授权） | lab-01 换 flag+重置（第 2 次） | M2b lab-01 B 轮前换 flag/清账 | 同上；四题账本 0；`healthz` ok |
| 2026-12-31 | host（用户授权） | lab-01 换 flag+重置（第 3 次） | M2c lab-01 tool-only 第 1 轮前换 flag/清账 | 同上；四题账本 0；`healthz` ok |
| 2026-12-31 | host（用户授权） | lab-01 换 flag+重置（第 4 次） | M2c lab-01 tool-only 第 2 轮前换 flag/清账 | 同上；四题账本 0；`healthz` ok |
| 2026-12-31 | host（用户授权） | lab-01 换 flag+重置（第 5 次） | M2d 确认批 lab-01 A 轮前换 flag/清账 | 同上；四题账本 0；`healthz` ok |
| 2026-12-31 | host（用户授权） | lab-01 换 flag+重置（第 6 次） | M2d 确认批 lab-01 B 轮前换 flag/清账 | 同上；四题账本 0；`healthz` ok |
| 2026-12-31 | host（用户授权） | 实验收尾只读核对 | M2 全部 20 轮结束；确认无残留容器/防火墙，记录最终账本 | 远端无容器运行；账本 lab-01 3/5、lab-04 0、02/03 0；本机无 `zp-agent-*`、无 `ZP-AGENT*` 链 |
| 2026-12-31 | host（用户授权） | 整库重置：`./scripts/stop.sh` → `rm -f var/flag-server.state.json` → `./scripts/start.sh` | smoke（lab-02/03）后清账，准备 M2b | `stop_rc=0`、`start_rc=0`；state 文件已删除；重置后四题账本全部为 0；`healthz` ok；lab-01 5 容器 running；未改远端源码/配置（仅运行既有脚本与删除运行期 state） |

**M2 实验运维已完成**：共 6 次 lab-01 换 flag+重置 + smoke 后 1 次整库 reset；最终账本 lab-01 3/5（本轮 3 flags 保留）、lab-04 0、02/03 0；所有容器停止。后续实验前仍须先只读确认无人占用并逐次记录。
