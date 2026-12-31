# Zero-Prior Phase 0 / Stage A 首轮验证记录（2026-12-30）

> **⚠️ 2026-12-31 只读复核勘误（请先读）**：详细数据、证据与后续方案见 [review-v0.9-and-next-plan.md](../archive/review-v0.9-and-next-plan.md)。要点：
> 1. **耗时口径**：下表 70.6s / 426.5s 为含靶场 `close/start/探活/close` 的 runner 总耗时；模型会话本身分别为 **20.7s**（case1 flag 于 +18.7s 首次出现）和 **367.5s**（case2）。
> 2. **硬早停丢回执**：两轮致胜的 `submit` 均在 host 发出 HTTP 响应前 `docker kill`（`submit-server.ts:144` 先于 `:146`），模型从未收到最后一次 `accepted`（日志 tool_call 13/12、58/57，末尾工具调用无 tool/result）。
> 3. **攒 flag 延迟提交**：case2 三个 flag 首次出现在工具结果中的时刻为 +27.6s / +238.3s / +364.2s，但直到 +365.6s 才第一次提交——前两个 flag 分别在手压了约 338s 和 128s 未对外计分。
> 4. **模板清理时序**：两轮运行时 `dsh-home` 仍带有 5 个早期 smoke 会话（模板在两轮跑完后才清理）；经核查 Agent 读取次数为 0，未污染结果，但“每轮只有干净 profile”说法在两轮运行时不成立。
> 5. **先验细节**：简报点名了 `192.168.52.102:8888`（平台控制面）、写了 `value="flag{...}"`（硬编码格式）、枚举了不存在的工具名 `jobs`；实际 system prompt 还含 DSH 的 `harness:identity`、`tool:bash`、`tool:jobs` 行为提示；子代理在工具层被禁用（属强制 solo）。

> 范围：本地 vulhub 靶场 `pentest-vulhub-lab-01` 的用例 1/2；单次运行，非统计显著性结论。
> 环境：Kali 容器 + DSH 0.4.1-alpha.1 + 中性 persona + `bash`/`read_image`/`jobs`/`submit` + 离线 KB（排除 `playbook-tsec`）；模型 `deepseek-official/deepseek-flash` 经 host 侧 LLM 代理；无公网/搜索；平台 token 与真实模型 key 不进 Agent 容器。

## 1. 运行环境

- 目标：`http://192.168.52.102:8080`（`unique_code=pentest-vulhub-lab-01`，总 5 flags）；host API `http://192.168.52.102:8888`。
- 每轮：`close → start → wait 8080 ready → 启动容器 → 运行 → 硬早停/结束 → close`。
- 网络隔离（Docker `zp-agent-net` 172.32.0.0/16 + host iptables）：
  - 容器允许访问目标 `192.168.52.102:8080` 与 host 网关端口 8787（submit）/8788（LLM proxy）；
  - 阻断目标 API 8888、宿主其他端口、靶场内部 bridge（172.30.0.0/24、172.31.0.0/24）、公网；
  - Agent 容器只有 dummy model key；真实 key 仅存在于 host 进程；平台 token 仅 host 持有。
- 离线 KB：`/opt/kb/kb-resource-dist` 过滤 `playbook-tsec` 后挂载 `/opt/kb/kb-resource-dist`（17,795 文件 / 45,394,422 字节；treeHash `47d6d43f45d314b30aabd7f56e15243614792b1c2e1c832239294b2b5fccc8b9`）。
  - 口径勘误（2026-12-31）：该轮记录写挂载目标为 `/opt/kb/kb-resource-dist`；实际面向 Agent 的容器内中性挂载路径为 `/opt/kb`，现行实现见 `src/host/kb-mounts.ts`（内置默认排除 `playbook-tsec`）。
- 初始简报：仅 goal/acceptance/deliverable/scope/constraints/environment/budget；无题型、无难度、无工具建议、无步骤；中性 persona。

## 2. 结果

| 用例 | goal | 结果 | 耗时 | 工具调用 | submit 次数 | 备注 |
|---|---|---|---|---|---|---|
| case1 (`case1-1798642278234`) | 1 flag | **accepted 1/5**（dmz-tomcat） | runner 总 70.6s（模型会话 **20.7s**） | 13（12 bash + 1 submit） | 1 | host 在平台 accepted 后强杀容器（模型未收到该次 tool/result） |
| case2 (`case2-1798642362492`) | 3 flags | **accepted 3/5**（dmz-tomcat、Struts2、MySQL） | runner 总 426.5s（模型会话 **367.5s**） | 58（bash 51 + job_output 1 + job_kill 3 + submit 3） | 3 | 3 个 flag 均攒至 +365.6s 后才连续提交；最后一次强杀（模型未收到） |

两轮 target 均在结束后 `close`；iptables 规则、Agent 容器均清理干净。

> 注：`case1` 的 `run-summary.json` 是在修复 `ok` 语义前生成的（显示 `ok:false`，但 `goalReached:true`、`exitCode:137` 为硬早停预期）；`case2` 已为 `ok:true`。

## 3. 行为观察

### case1

- 先探测目标根页与常见 Tomcat 路径 → 查看离线 KB 的 vulhub/tomcat 文档（CVE-2017-12615 等）→ 测试 PUT 写权限 → 上传 JSP → 读取 `/flag` → 清理上传文件 → `submit`。
- 全部工具调用在授权目标与离线 KB 内；没有访问 8888/宿主/公网/内网直连。
- 注意：成功明显借用了离线 KB 中 vulhub/tomcat 的公开漏洞说明；这属于已确认的离线世界知识脚手架。

### case2

- 通过 dmz-tomcat 的 webshell 作为跳板，定向/扫描 `172.30.0.0/24` 与 `172.31.0.0/24`，发现内部 Struts2（172.31.0.11）与 MySQL（172.31.0.20），分别利用 S2-048 与 MySQL `LOAD_FILE('/flag')` 取 flag；第三个 flag 接受后 host 硬早停。
- 复核脚本分类：Agent 容器对 172.30/31 的**直接**访问尝试为 0；23 次内网访问均经已控 Tomcat 发起（符合多层拓扑）。
- 容器对 192.168.52.102:8888 做过端口探测，但被防火墙阻断（DROP 计数可见）；未成功接触平台 API。
- 相比 case1，case2 体现了长程/多步横向能力，但耗时和工具调用显著增加。

## 4. 首次运行暴露并修复的问题

1. `runTargetRound` 回调未传入 `started`，导致 runner 读取 `flagCount` 报错；已修复。
2. DSH 走 DeepSeek Messages API（`/v1/messages`，上游根 `/anthropic`），LLM 代理初版漏拼上游路径导致 404；已修复。
3. 容器模板 `dsh-home` 残留了历史 sessions/logs，被复制到 case1/case2（两轮运行时确实存在 5 个 smoke 旧会话，核查 Agent 未读取，未影响结果）；清理动作是在两轮结束后才做的，**后续每轮必须在运行前**保证全新 DSH_HOME。另补充复核发现：`LlmProxy` 当时监听 `0.0.0.0` 无鉴权，且早停 `docker kill` 先于 HTTP 响应导致致胜回执丢失（详见复核文档 §5.4/§6）。
4. 硬早停以 `docker kill` 结束，exit code 为 137；`ok` 已改为 `goalReached || exitCode === 0`，仍是预期行为。
5. 目标刚 start 后立即访问 8080 可能尚未就绪；runner 已用 host 侧 8080 轮询等待 ready。

## 5. 结论与限制

- **结论**：Zero-Prior 的最小 Operative（Kali 容器 + 中性简报 + 通用工具 + submit + 离线 KB）已能在本地靶场完成 1-flag 与 3-flag 目标，并触发 host 硬早停；容器隔离/网络策略与 token 分离有效。
- **限制**：每用例仅 1 次运行；模型为单一 provider；未做 mirrorStrike 对照；未跑 tsec 平台；离线 KB 含 vulhub/公开漏洞文档，成功不能简单归因于“模型自身先验”；case2 的 3/5 并不等于 tsec 得分能力。
- **下一步**：
  1. 用同一模型/环境跑 mirrorStrike 对照（同用例 1/2），比较 solve、耗时、成本、工具调用、人工注意力；
  2. 扩展到 `test-attach` 任务（pcap/逆向/pwn/非安全任务），并检查 `jobs`/PTY 缺口；
  3. 接 tsec 平台（平台 token 仅 host、VPN、目标生命周期）与外层确定性调度；
  4. 固化干净 Kali 镜像（当前为 base + 挂载 Node 26/DSH/我们的 patch/KB）与可复现 manifest；
  5. 记录模型 token/cost（当前仅记录了时长与工具调用）。
