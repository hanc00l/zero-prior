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

**后续泛化测试原则**：真正的留出验证使用**新的、未出现在本表中的自建随机 flag 靶场题**或 hosted 闭卷成绩；本表内题目只用于接口 smoke 与行为对比。
