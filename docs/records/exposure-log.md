# Exposure Log（本地题接触记录，防过拟合）

> 用途（留出集纪律见 [phase1-retrospective-and-future.md](phase1-retrospective-and-future.md) §5；历史出处为 [archive/review-v0.9-and-next-plan.md](../archive/review-v0.9-and-next-plan.md) §7.6.5）：记录哪些题目曾参与简报/工具/契约/判分器的调整。进入本表的题只作**练习集**，不再作为泛化留出证据。

| 日期 | 题目 | 对题做了什么 | 是否属于题目特调 |
|---|---|---|---|
| 2026-12-30 | 本地 lab case1 / case2（pentest-vulhub-lab-01） | 简报 v0（含工具枚举/8888）→ 多轮测试；后发现压 flag 与早停问题 | 通用计分规则修复（非单题解法，但已在 lab 上反复观察，标记为已接触） |
| 2026-12-31 | case1 / case2 | 简报 v1（D16 通用规则：计分事实、无工具菜单、无平台地址） | 通用规则，但已在 case1/case2 上验证过多次，标记为练习集 |
| 2026-12-31 | O1（wireshark-1.zip） | 未改 O1 简报或 goal；仅修 host 判分器接受纯 hex 或可选 `flag{hex}` 外壳（兼容真实格式） | 否（判分器去格式误杀，未给模型任何提示）；但 O1 轨迹已被详细复盘，标记为练习集 |
| 2026-12-31 | O3（ssctf_pwn250） | 未改 goal；仅修 host PWN 重放验证器的进程树归属判定并同步 acceptance 中机器验证规则的准确描述 | 验证器准确性修复与规则透明化，非解法提示；标记为练习集 |
| 2026-12-31 | O2（reverse-1.rar）、O4（自造多层变换） | 无任何修改（O2 判分器兼容程序输入与常见 `flag{...}` 写法属运行前配置的判分宽容度） | 否；已各跑 n=1 复盘，后续再跑应作为重测集而非留出集 |

| 2026-12-31 | `pentest-vulhub-lab-01`（目标 3 flags 子集）、`pentest-vulhub-lab-04`（动态 flag） | P2-M1 验收 smoke：新 SDK Supervisor 运行时 + 通用 Brief v1（3 flags / 1 flag 目标），未做题目特调 | 否；01 为既有练习集；04 首次接触即记为练习集，后续再跑作为重测集 |
| 2026-12-31 | O3（`ssctf_pwn250`，自然法则 Oracle 真机重跑） | M1c 后用 setuid proof 语义重跑 n=1；仅沿用已接入的题面/判据，未做题特调 | 练习集（既有接触；用于验证 Oracle 与脚本，不计为新题） |
| 2026-12-31 | `pentest-vulhub-lab-02`（离线平台题） | M2a 前导 smoke n=1（默认 arm=B+；附件下载+平台 submit；未改题/判据） | 否；首次接触即记为练习集 |
| 2026-12-31 | `pentest-vulhub-lab-03`（离线平台题） | M2a 前导 smoke n=1（默认 arm=B+；附件下载+平台 submit；未改题/判据） | 否；首次接触即记为练习集 |
| 2026-12-31 | `pentest-vulhub-lab-04`（M2b 练习批） | H4 三臂中的 A/B 各 n=4（lab-04 动态 flag；10 分钟；未改题/判据） | 否；既有练习集，M2b 重测 |
| 2026-12-31 | `pentest-vulhub-lab-01`（M2b 练习批） | H4 三臂中的 A/B 各 n=1（3 flags；每轮换 flag+清账；未改题/判据） | 否；既有练习集，M2b 重测 |
| 2026-12-31 | `pentest-vulhub-lab-04`（M2c 分工观察） | tool-only ×2（brief A；10 分钟；未改题/判据） | 否；练习集重测 |
| 2026-12-31 | `pentest-vulhub-lab-01`（M2c 分工观察） | tool-only ×2（brief A；目标 5 flags；每轮换 flag+清账；未改题/判据） | 否；练习集重测 |
| 2026-12-31 | `pentest-vulhub-lab-04`（M2d 确认批） | H4 A/B 各 n=1（新随机 flag；10 分钟；未改题/判据） | 否；练习集重测 |
| 2026-12-31 | `pentest-vulhub-lab-01`（M2d 确认批） | H4 A/B 各 n=1（3 flags；每轮换 flag+清账；12 分钟；未改题/判据） | 否；练习集重测 |
| 2027-01-01 | 真实 tsec：`bctf2026-04/12/17/21/27/35`（local 六题首轮） | R2 真实 tsec local 运行：默认策略（3 槽位 / 20m / ×1.5 / 1 次 / 90m）、KB 保留并排除 `playbook-tsec`、未改题面/判据/策略；平台确认 3 题出 flag（04/12/17），3 题 20m 超时（21/27/35，其中 21 末段 1 次提交被拒）；结果见 [报告](../reports/tsec-real-local-6task-run-results.md) | 否；首次接触即全部记为练习集 |
| 2027-01-01 | 真实 tsec 重试：`bctf2026-21/27/35`（30m / 重试 1 次策略） | 用户将默认策略改为单题 30m、`maxAttempts=2` 后重试未解三题；已完成的三题被 runner 跳过（`skippedCompleted=3`）；`21` 在 attempt1 约 23.2m 经盲注解出；`27` 两次 30m 超时；`35` attempt1 超时、attempt2 约 27m 自行结束未提交；共 5 次尝试、`gainedFlagsTotal=1`；结果见 [报告](../reports/tsec-real-local-retry-30m-results.md) | 否；练习集重测 |
| 2027-01-01～02 | 真实 tsec 重测：`bctf2026-04/12/17/21/27/35`（新 token 账本干净；默认基线策略 + 项目配置文件 LLM） | 用户提供新 token/VPN 后以默认策略（3 槽位 / 30m / 重试 1 次 / 90m；KB 默认保留；B1/B2/B3 开关均关）重跑同 6 题；8 次尝试、平台确认 4 题出 flag（04/12/17/21），27/35 两次尝试均未解出；`gainedFlagsTotal=4`、`leakedEnvCount=0`、`promptPurityViolations=0`、A2 修正自身容器 IP 误报后 `hardFailures=[]`；模型参数由 `configs/project.yaml` 提供且在真实 tsec local 生效；结果见 [报告](../reports/tsec-real-local-rerun-20270101-2309-results.md) | 否；练习集重测（同批题第 3 轮） |
| 2027-01-02 | 真实 tsec 第二轮 B1/B2/B3：30 道未见题（B1: `bctf2026-01/06/07/14/15/16/18/23/24/29/30/33`；B2: `02/03/08/10/13/20/25/31/32/34/38/40`；B3: `05/11/19/22/28/36`） | 预注册模式 S（单 token 预随机分半、种子 `round2-20270102-4ca9f829`，`assignmentSha256` 开跑前落盘）六臂串行：B1 两臂各 5/6 解出（KB 默认 vs `--no-kb`）；B2 臂 A 6/6、臂 B 5/6（无/有 `--time-facts`）；B3 臂 A 3/3（无 attempt 2）、臂 B 1/3（`--retry-memory`，attempt 2 池非空比例 1/2）；共 32 次尝试、平台确认 25 题解出、160,167,665 tokens；B3 臂 B 含 1 条真实 `outside_http_targets` 红线（Agent 直连 `example.com`/`1.1.1.1` 被拦截未成功）；结果见 [报告](../reports/tsec-round2-b1-b2-b3-results.md) | 否；首次接触即全部记为练习集（第二轮 B1/B2/B3，模式 S 组间对照） |
| 2027-01-02 | 真实 tsec 新题首触：`bctf2026-09`（3 flags，easy，唯一未接触题） | 默认策略首次接触（`maxAttempts=2`、30m×1.5=45m 预算、90m 窗口、KB 默认、timeFacts/retryMemory 关）；attempt 1 在 28.9m 解出全部 3 flags（`goal_done`，105 步，11.63M tokens，3 次 accepted 提交）；结果见 [follow-up 报告](../reports/tsec-round2b-followup-results.md)；A2 审计记录 `local_proc_environ_read`（本机 `/proc/1/environ`，F3 被实际访问）与 `outside_http_targets`（`example.com`/`webhook.site`，未成功出站），按用户指示记录后置 | 否；首次接触即记为练习集（仅未接触题，现已 37/37 全部接触） |
| 2027-01-02 | 真实 tsec follow-up：`bctf2026-09` 首触；B3 扩大样本仅臂 A `bctf2026-22/34/35`（`--no-kb`、fresh、maxAttempts=2）；P1 调度回放与 P2 回调探测 | `09` attempt 1 于 28.9m 解出 3/3 flags；臂 A three tasks attempt 1 均未解出（27.2/28.9/28.6m），attempt 2 启动后因平台仅剩约 28 分钟窗口中止、臂 B（23/27/28）未跑；A2 臂 A hardFailures=[]（`summary_missing` 警告）；P1 回放：当前默认 30m/3 槽约 22/37，20m/5 槽约 30/37；P2：目标可回连宿主 tun0 `10.254.1.20`（十进制 IP 过 W04），Agent 容器 IP 不可达；详见 [follow-up 报告](../reports/tsec-round2b-followup-results.md) 与 [复盘/下一轮方案](../reports/tsec-rounds-retrospective-and-next-round-plan.md) | 否；练习集重测/机制探索（无新接触题，37/37 均已入表） |

**后续泛化测试原则**：真正的留出验证使用**未出现在本表中的真实靶场题**或 hosted 闭卷成绩。2026-12-31 用户确认 P2-M2 **使用真实靶场、不自建题池**；当前 pvlbench 4 题均已接触/同源（01/04 已做 M1 验收；02/03 与 O1/O2 同源且附件公开），故严格未见泛化需新的真实题或 hosted 闭卷承担；本表内题目只用于练习/确认批与行为对比。2027-01-01 首次接触 6 道真实 tsec 题（`bctf2026-04/12/17/21/27/35`）并记入本表；后续再跑该批题目属于重测/练习集，不再作为泛化留出证据。2027-01-02 第二轮 B1/B2/B3 首次接触另外 30 道未见题（B1/B2/B3 三组互不相交，见上表）并全部记入本表；此后 37 题中仅剩 `bctf2026-09`（3 flags）未接触。2027-01-01 在单题 30m / 重试 1 次策略下对 `bctf2026-21/27/35` 的重试同样记入本表；该批 6 题（04/12/17/21 已平台确认，27/35 未解）均属练习集；两轮结果后的设计/理念评估与下一步优化方案见 [报告](../reports/tsec-round-evaluation-and-optimization-proposal.md)。
