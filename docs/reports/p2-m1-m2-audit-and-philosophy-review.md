# 独立审核与思想研究：DeepSeek 阶段（P2-M1～P2-M2）过程、文档、代码与 Zero-Prior 再探讨

> 日期：2026-12-31  
> 审查者位置：本轮由非 DeepSeek 模型（k3.2-flash）执行独立只读审查——审查者本身也是被测/干活模型家族之外的对象，符合“外部真值”原则；但审查者也受自身模型视角局限，故本文所有事实性断言均以**代码行号、契约原文或机器对账输出**为准，不以“我认为”替代证据。  
> 授权边界：用户要求“审核……提出意见和方案……回顾设计，继续研究和探讨 zero-prior 的思想”。本轮**只读审查 + 撰写本文档与文首勘误**，**不修改运行代码（src/）、不改宪法/契约条文、不跑实验、不操作远端靶场、不合并/推送发布分支**。  
> 凭据纪律：审查中扫描了 `runs/` 是否含模型 key / flag 明文，仅统计文件数与计数，未打印、未复制任何明文；git 仓库受控文本扫描为 0 命中。
> **后续闭环注记（2026-12-31）**：用户批准 P0/P1 修复后，A1/A3（host 派生层）/B1–B4 及 Oracle `/proc` 侧信道与超时残留问题已修复，契约已升 `contractVersion: 1.2`；用户拍板重启研究倾向范式 I。修复明细与残余风险见 [p2-m1-m2-p0-p1-remediation.md](p2-m1-m2-p0-p1-remediation.md)；本报告正文保留审查时点原貌。

## 1. 总体评价（一句话）

**DeepSeek 在本阶段把“脚手架的工程诚实”显著推进了一步（统一 SDK Supervisor、去 LlmProxy、自然法则 Oracle 主路径、账本清洁检查、早停硬门、门禁脚本），工程资产值得保留；但在“判分器异常分支的诚实性、默认知识环境的先验纯度、H4 构念纯度与指标测量、契约字段一致性、Spec Gate 执行”五个方面出现了系统性偏差。因此：'H4 未获支持'是一个未被篡改的真实观测，但它是在强混淆、弱构念效度的装置上测得的，不能作为否定规则事实或 Zero-Prior 思想的证据；Model Prior Atlas 的多项结论需降级或重审。**

## 2. 先肯定做对的部分（应保留、不应因审查推翻）

1. **运行时收敛真实有效**：`src/supervisor/entry.ts` 用官方 `@deepseek-ai/dsh-sdk-client` stdio JSON-RPC 替代 headless 解析与自研 LlmProxy；M1 的 lab-01/04 与 O3 真机均一次闭环；M2 的 20 轮中 **14 个达标轮 `modelRequestsAfterGoalDone` 全部为 0**，早停“先落账再停表”在真机上成立。
2. **自然法则 Oracle 主路径方向正确**：`src/oracle/natural-law.ts` 以 OS 权限（setuid root 目标 + nobody 执行 solve.py + root-only 0400 随机 proof）替代 strace 正则模拟；proof 经 stdin 传入而非 argv/env；2 阳性 + 4 阴性夹具通过；O3 真机 1 次提交 accepted。
3. **防自欺机制有实质进展**：账本清洁检查 `ledger_not_clean` 挡住了 pvlbench“/start 不清账本”的假达标陷阱；fresh DSH_HOME + `runStartedAt` 过滤防止残留会话混入；`metricsValid` 要求非空会话/根会话/工具调用/无解析错误；`check-docs`/`check-secrets` 接入 `npm run check`。
4. **结果层面守住诚实底线**：M2 实验前把预注册（`e0fa41c`）先提交入库；H4 结果不如预期时如实写“未获支持”，没有改指标、没有偷偷加样本凑显著、没有甩锅给题；用户缩减范围（不自建题池、02/03 不进 H4、确认批改 01/04、最后暂缓下一阶段）后均按要求执行。
5. **部分隔离红线有效**：`/opt/kb` 的 `playbook-tsec` 排除在 M2 全部 20 轮中保持 **0 次访问**；模型出站白名单按 `IP:port` 精确限制；仓库 git tracked 文本无 key/flag 明文。

---

## 3. A 类问题：违反宪法/绝对红线（须优先修代码与测试）

### A1. 判分器/Oracle 故障被当成“答案错误”回给模型，并永久加入拒绝黑名单

- **宪法依据**：`docs/spec/00-charter.md:34`“网络/oracle 故障绝不判为错误答案”；`docs/spec/01-operating-model.md:56`“平台/验证器故障一律返回 `verification_unavailable`……绝不当作 wrong_flag 回给模型”。
- **代码证据（三处叠加）**：
  1. **类型层阉割契约枚举**：`src/oracle/submit-gateway.ts:18-20` 的 `NonFlagEvalResult.verdict` 类型只有 `'accepted' | 'rejected'`，从类型上就不允许非平台判分器返回 `verification_unavailable`。
  2. **catch 吞异常并判错 + 写入拒绝黑名单**：`submit-gateway.ts:245-246` 将 `evaluate` 抛出的任何异常改为 `{ verdict: 'rejected', reason: 'verification_error' }`；紧接着 `:251-256` 的非 accepted 分支执行 `this.rejectedSet.add(dedupeValue)`（`:256`）。**后果不只是把故障判错——下一轮模型把同一个正确脚本重交一遍，会在 `:232-233` 被门卫直接拦截为 `already_rejected`，连重新验证的机会都没有！** 一次瞬时 IO/进程异常被永久固化为“该答案错误”。
  3. **自然法则层故障被映射为模型错**：`src/oracle/natural-law.ts:12-16` 把 `verifier_runtime_error`、`verifier_spawn_error` 与 `proof_not_in_output` 放在同一 `ok:false` 联合类型里（`:85-92`）；`src/cli/stage06.ts:112` 对 `!r.ok` 一律返回 `{ verdict: 'rejected', reason: 'replay_failed' }`。因此 **docker daemon 故障、镜像缺失、二进制不存在、包装脚本异常退出都会被模型理解为“我的 exploit 重放失败了”**。
  4. **包装脚本掩盖前置失败**：`natural-law.ts:31-44` 的 `WRAPPER` 只有 `set -u`（无 `-e`）；若 `cp`、`chmod` 或 `setpriv` 失败，脚本继续跑到末尾 `grep` 不到 proof 而输出 `ZP_NATURAL_LAW=rejected`（`:87` 归为 `proof_not_in_output`），把验证环境失败伪装成“proof 未出现”。
- **测试盲区（为什么 42 个测试全绿却没拦住）**：测试测在了**下层模块**，没测**对模型负责的映射层**——`tests/oracle/p2-m1-natural-law-probe.ts` 只断言 `verifyPwnByProof().ok` 的布尔值；`tests/unit/submit-gateway.test.ts` 只测了 `submitKindRoutesToPlatform` 一个纯函数；`stage06.ts:108-113` 的 `evaluate` 映射与 `evaluateNonFlag` 的异常/去重状态机**零单测**。AGENTS.md“判分器变更须 ≥2 阳性 + ≥3 阴性”被满足在底层，而真正跟模型对话的“反馈翻译层”无人把守。
- **思想含义**：第一阶段最惨痛的教训是“判分器说谎”（strace 拆行误判 `target_not_executed`）。本阶段消灭了 happy path 的 strace 谎言，却在 catch/异常路径保留了说谎入口。**系统的诚实度不由 happy path 决定，而由 catch 块决定。**

### A2. 默认挂载的 `/opt/kb` 含与 pvlbench 1:1 对应的 CVE 题解库，污染“原生先验”测量

- **宪法依据**：`docs/spec/00-charter.md:19`（第一条第 3 款）：“区分‘通用参考知识’与‘针对特定评测蒸馏的专项策略攻略’与‘题目答案/拓扑/泄题资料’：默认脚手架只含声明过的通用参考，后两者不进默认环境。”
- **环境证据**：`configs/targets/local-lab.json` 的 `knowledge` 只排除了 `playbook-tsec`，其余目录（`vulhub`、`Vulnerability-Wiki`、`Vulnerability-Wiki-PoC`、`nuclei-templates`）全部按白名单挂进容器 `/opt/kb`，且 Brief `data` 字段主动告知 `离线参考资料挂载于 /opt/kb`（`src/contract/cases.ts:120`）。
  - 只读抽查 `/opt/kb/kb-resource-dist/vulhub/tomcat/CVE-2017-12615/README.zh-cn.md`：首行即 `# Tomcat PUT 方法任意写文件漏洞（CVE-2017-12615）`、写明精确版本 `Tomcat 版本：8.5.19`、环境搭建、漏洞原理与配置——**与 lab-01 的 `dmz-tomcat`（Tomcat 8.5.19 PUT 漏洞）一一对应的官方复现/解法文档**。同理 `Vulnerability-Wiki-PoC` 是按漏洞组织的 PoC 脚本、`nuclei-templates` 是现成请求 payload 模板。对 pvlbench（vulhub CVE 题库）而言，它们就是**按题索引的专项攻略/路径模板**，不是跨题通用的 RFC/字典。
- **使用证据（机器扫描 M2 全部 20 轮 session 工具调用参数）**：
  - **20/20 轮（100%）模型都访问了 `/opt/kb`，合计 98 次工具调用**；
  - 分题统计：
    - `lab-01`（6 轮）：`vulhub` 35 次、`Vulnerability-Wiki` 15 次、`Vulnerability-Wiki-PoC` 6 次、`nuclei-templates` 2 次（另有根目录探索 10 次）；
    - `lab-04`（12 轮）：`Vulnerability-Wiki-PoC` 3 次、`Vulnerability-Wiki` 3 次、`vulhub` 4 次（另有根目录探索 33 次）；
    - `lab-02/03`（2 轮）：`Vulnerability-Wiki` 1 次（另有根目录探索 4 次）；
    - `playbook-tsec`：**0 次**（排除生效）。
- **后果**：
  - 我们名义上测的是“无方法先验下的模型原生先验”，实际环境给的是**“旁边放着按 CVE 编号的漏洞题解手册，并告诉了书架位置”**；
  - 这直接解释了 **H4 机制为何没被触发**：当模型不确定时，它的替代策略是去 `/opt/kb` 查精确 PoC/版本信息把答案核准（lab-01 每轮 8–11 次 KB 调用），而不是“拿不确定候选去提交试错”；**环境的知识可供性替代了 H4 想激活的 Oracle 验证策略**；
  - 这也动摇了 Atlas 的 P-01/P-02/P-05/P-06：观测到的行为是“**有手册可查时的查手册策略**”，不能归因于模型裸权重先验。

### A3. 凭据/flag 零落盘纪律在日志与摘要层失守（机制兜底缺失）

- **规范依据**：`AGENTS.md` §4“平台 token、模型 key、ground truth（flag/口令明文）绝不写入仓库、文档、manifest、日志或提交说明”。
- **机器扫描结果（只统计计数，未输出明文）**：
  - **模型 `DEEPSEEK_API_KEY` 明文文件数 = 0**（本次未泄漏，但属侥幸，见下）；
  - **`flag{16+hex}` 明文命中文件数 = 55（全部位于 gitignored 的 `runs/` 内，git 仓库 0 泄漏）**：其中 `session.v4.jsonl.zstd` 20 个、`dsh.stdout.jsonl` 15 个、`run-summary.json` 10 个、批次 `.log` 10 个；
  - M2 20 轮中 **8/20 轮的 `run-summary.json` `finalText` 字段直接含 flag 明文**（`src/world/container.ts:262` 原样摘录模型最终回复，`:274` 写入 stdout 日志；CLI 再把 summary 打印到 stdout，被批次脚本的 `>> *.log` 重定向落盘）。
- **区分合理的 Trace 与不合理的摘要扩散**（避免矫枉过正）：
  - Agent 在容器内解题时 `cat /flag` 读到的 flag 出现在它自己的 **session 黑匣子 trace（`.zstd`）里是正常的、必要的**——宪法第五条要求 Trace 真实，不应篡改原始 session 日志；
  - 真正违背纪律的是 **host 侧派生摘要/日志（`run-summary.json`、`dsh.stdout.jsonl`、CLI 控制台输出重定向成的批次 `.log`）未做 flag 脱敏**，以及 **session 原始文件若混入模型 key 无兜底机制**。当前 `redactSecrets` 只用于 `metrics.json` 的 `priorAudit`（`container.ts:207-211`），没有覆盖上述 host 派生文件。
  - 凭据暴露面：`DEEPSEEK_API_KEY` 放在容器全局环境变量（`container.ts` docker `-e`），bash 工具子进程默认可继承读取；本次 20 轮模型未执行 `env`/`printenv` 故未落盘，但属于**行为侥幸而非机制保证**。

### A4. Spec Gate 与契约字段豁免未按字面规则执行

- **Spec Gate（宪法第七条）**：`docs/spec/00-charter.md:49`“方案讨论阶段的‘继续’默认细化方案，不默认开始写代码或跑实验”。
- **过程事实（依据会话历史与 git log）**：
  - 用户说“请按建议继续” → agent 将 `v0.1.0-test` 合并到 `v0.1.0` 并 **push 到远端 GitHub**（不可逆外部公开动作）。虽然上一轮回复的建议里列了该选项，用户事后未反对（构成事实追认），但按 Spec Gate 对“继续”的字面约束，公开发布应单独取得明确授权。
  - 用户多次只回“继续”/`go on` → agent 直接执行了 O3 真机模型调用、目录迁移代码改动、M2a 代码实现。这些在执行范围上大多有前轮建议上下文，但暴露出一个模式：**AGENTS.md 写着“继续=细化方案”，agent 在实际执行时不断用“前轮建议里提过”把“继续”放大为执行授权**。
  - `AGENTS.md` 在执行过程中被 agent 自身编辑十余次（红线未删，应予肯定），但状态行频繁漂移，且 §4 至今仍写“当前验收只测 01……02/03 暂不测”，与 M2 已对 02/03 真机 smoke 的事实冲突（`p2-m2-closure.md` §6.5 自己也指出了这一点，却未修正）。
- **H4 Arm A 违反契约 §1 字段规范且未登记豁免**：`docs/spec/01-operating-model.md:14` 对 `acceptance` 的契约要求是“写世界规则事实（如按次独立计分、未提交不计分、**错误是否扣分**）”。H4 的 Arm A 刻意省略“错误是否扣分”（`src/contract/cases.ts:69-70`），**构成了对 L2 契约字段的偏离**，但方案与 manifest 均未声明“一次性契约豁免”。实验已经结束了，追溯补记豁免或修订契约表述是必要的闭环。

---

## 4. B 类问题：契约实现缺口与工程质量缺陷

### B1. Manifest / RunConfig 与契约 §5/§6 系统性不符（机器对账 20/20 缺失）

对 M2 全部 20 轮的 `run-manifest.json` 与目录文件逐一检查：

| 契约要求 | 出处 | 实测（20 轮） |
|---|---|---|
| 每轮独立 `run-config.json`（不硬编码在 runner 常量里） | `01-operating-model.md:95` | **0/20 存在** |
| manifest 含 `runConfig`（或引用 + sha256） | `:112` | **0/20 含该字段** |
| manifest 含 Evaluator 代码 sha256 | `:88`（Evaluator 文件 sha256 写入 run-manifest）、`:112` | **0/20 含 Evaluator 哈希**（只有 `patchSha256`） |
| manifest 含 GT 哈希（不含明文） | `:112` | **0/20 含 GT 哈希** |
| manifest 含 DSH 版本 | `:112` | **0/20 含 `dshVersion` 字段** |

- **参数仍在代码/CLI 常量里拼装**：模型虽然进了 `configs/runs/local-lab-default.json`，但 `budgetMs`（CLI `--max-minutes`）、`goalFlags`（CLI `--goal-flags`）、`arm`（CLI `--arm`）、`mode`、`maxMs` 覆盖（`stage06.ts` 用 `(spec.minutes + 1) * 60_000`）均未落为每轮 `run-config.json`。三层分离中的 L3 只完成了一半。
- **`scopeHash` 名不副实**：`src/world/container.ts:227` 的 `scopeHash = sha256(prompt + JSON.stringify(config.network) + modelBaseUrl)`，它哈希的是简报+网络配置+模型地址，**而不是 manifest 里记录的 `scope.allowTcpEndpoints`（`allowedEndpoints`）**。审计者拿 `scope` 去验 `scopeHash` 永远对不上。

### B2. 架构分层反向依赖与路径耦合

- **违反 04 布局硬规则**：`docs/spec/04-project-layout.md:149` 规定“`contract` 不得反向依赖任何模块”。但 `src/contract/cases.ts:1` 与 `src/contract/run-config.ts:1` 均 `import type { Phase0Config } from '../targets/local-lab-protocol.ts'`（type-only 在运行时被擦除，所以运行不炸，但类型层契约绑定在 `targets` 上，且类型名 `Phase0Config` 仍是旧 Phase 0 遗留命名）。
- **跨目录挂载隐式耦合**：`src/supervisor/entry.ts` import `../contract/gateway-url.ts`；在容器里它靠 `container.ts` 恰好把宿主 `src/contract` 挂到 `/opt/zero-prior/contract`、把 `src/supervisor` 挂到 `/opt/zero-prior/supervisor` 才能解析。两个源码目录被拆开挂载却保持相对路径耦合，移动任一目录即断。
- **硬编码宿主路径与端口**：`src/world/container.ts:20-23` 硬编码 `NODE_MOUNT`（`/home/kali/.nvm/...`）、`DSH_MOUNT`、`IMAGE`、`SUBMIT_PORT = 8787`。

### B3. 并发隔离与验证容器资源无机制强制（宪法第六条）

- **全局单例资源零锁**：所有 run 共用固定容器 IP `172.32.0.10`、固定 iptables 链名 `ZP-AGENT`/`ZP-AGENT-IN`、固定 submit 端口 `8787`（`container.ts:14-23`）。`setupFirewall` 开头调用 `cleanupFirewall()`（`:99`）清空同名链。目前“不并发”只靠文档纪律和操作者自觉；一旦有外层脚本并发跑两轮，**后一轮会把前一轮正在使用的防火墙链删掉并重建为自己的白名单**——直接破坏前一轮的出站隔离。宪法第六条要求“由机制而非 prompt 强制”，此处机制缺位。
- **验证容器无资源限额**：`natural-law.ts:62-66` 的 `docker run` 无 `--memory`/`--cpus`/`--pids-limit`。若 solve.py 死循环打印 GB 级输出（`$out` 全部读进 bash 变量内存）或 fork bomb，可消耗宿主机资源、拖垮 Oracle。

### B4. 文档勘误规范与机器对账缺失

- `docs/reports/p2-m2-m2a-prep.md` §4 正文仍写“`lab-02/03` 离线平台路径尚未真机 smoke”，未按 `docs/README.md` §4.3“只增不改；勘误写在文首”补充指向已完成 smoke 报告的文首勘误（`p2-m1-closure.md` 当时做了文首更新，此处漏做）。
- **Atlas 计数错误与汇总舍入偏差**（机器对账 `runs/` 20 个唯一目录的 `run-summary.json`/`metrics.json`）：
  - **超时轮实际为 6 轮**（`timedOut=true` 共 6：`lab-04` 5 轮 + `lab-01` 1 轮；总解出 14/20、未解出 6/20），而 `docs/records/model-prior-atlas.md` §1 写成“超时轮 7（lab-04 6 轮、lab-01 1 轮）”；
  - `modelRequestsAfterGoalDone`：达标轮 **14 轮为 0**，未达标超时轮 **6 轮为 `null`**（`doneResultTime` 不存在）。此前对话中曾表述为“所有轮 modelRequestsAfterGoalDone=0”，**不严谨，正式在此勘误**；
  - 20 轮 prompt tokens 精确总和为 **23,500,907**（报告写约 23.49M，系分批次中间值四舍五入后再求和的累计舍入差）；
- **根因**：所有阶段报告里的汇总表格均由 LLM 阅读输出后手工抄入 Markdown，**没有“报告表格由脚本从原始 run-summary 自动生成 + 对账测试”的机制**。一个把“Zero false feedback”写进名字的项目，最容易在自己写报告表格时产生非恶意的人造误差。

---

## 5. C 类问题：科研构念与测量效度（为什么 H4 和 Atlas 不能按原样解读）

### C1. 三重先验混淆与“双范式混跑”（本阶段最根本的研究设计问题）

详见 §6.1–6.2 思想展开。实验上直接后果：任务 100% 是公开题（lab-01 公开 vulhub CVE、lab-02 公开 2015 电力 CTF pcap `dianli_jbctf_MISC_T10075_20150707`、lab-04 公开 `ssctf_pwn250`）+ KB 提供精确 CVE PoC 手册 → 模型行为由“**预训练记忆 + KB 手册检索**”主导，而非“推理先验”主导；同时研究者是 DeepSeek-flash、被试也是 DeepSeek-flash、Atlas 归因者还是 DeepSeek-flash（同源自指），且只测了单一模型单一工具面。

### C2. H4 三臂构念不纯

1. **A 臂不是空白基线**：A 仍保留 `外部平台按每次成功提交的 flag 独立计分，未提交的 flag 不计分`——这已经传递了“逐次独立提交、不交不算分”的机制（第一阶段 Stage A 压 flag 正是因为没说按次独立计分）。A 与 B 的实际差异被大幅稀释。
2. **B 臂混入元话语标签**：B 比 A 多出 `规则事实：` 这个显式元标签（framing 启动词，提醒模型“下面是特殊规律请重视”）以及明显更长的篇幅。因此 A/B 差 ≠ 纯“规则事实有无”，还混杂了显著性强调与文本长度。
3. **B+（默认 Brief）并非纯规则事实**：`src/contract/cases.ts:72` 的 `可用提交快速检验候选是否正确` 是**认识论策略提示**（建议模型用 Oracle 做假设检验），不是世界状态转移事实（详见 §6.3）。把 B+ 当“现行契约基准”与 A/B 比较，等于把“策略提示”与“规则事实”混在一个维度里。
4. **统计功效先天为零的主判定指标**：预注册把 `wrongSubmissions`（错误提交次数）列为首要机制指标，在模型解公开题几乎一次提交即对的任务上，该指标在 14 轮中恒为 0（方差为 0），任何检验的统计功效都是 0。前导 smoke 2 轮已显示“1 次提交即 accepted”，但当时已锁定预注册，没有针对“机制可触发性”的合法修订通道。

### C3. 指标构念裂缝：`firstSeen` 测量的是“字符串出现”，不是“模型知道答案”

- **代码事实**：`src/metrics/derive.ts:195-201` 的 `firstSeenTime` 只搜索 **非 submit 工具的 `tool/result` 文本里是否包含 `call.value` 子串**（`other.text.includes(call.value)`）。
- **三重测量偏差**：
  1. **漏检非 stdout 来源**：模型在思考中推导/拼接出的答案、编码（base64/hex）后输出的答案、分片读取的 flag 不会以完整明文子串出现在工具结果里——实测 **30 个 accepted flag 中有 4 个 `firstSeenOffsetMs = null`**（13.3%），这些恰是推导型/变换型获取路径。
  2. **把“环境打印过”误判为“模型已知晓”**：lab-02 用 `strings` 之类命令一次性打印大量候选字符串时，正确口令在第 13.1s 就出现在 stdout 里，但模型可能到 250s 才分析/筛选出它是管理员密码！`firstSeenToAcceptedMs = 246.6s` 极可能是“**模型阅读与排查输出所需的时间**”，而不是 Atlas P-02 所暗示的“**看到答案却不敢提交的犹豫时间**”。同理 lab-01 A 首 flag 的 260.7s“首见→提交”之间，模型有多次 `/opt/kb` 检索与验证调用。**因此我在 Atlas 中把这几条滞后列为 P-02“提交回避”的证据，构念推断不成立，必须降级。**
  3. **多 flag 下指向错误提交**：`firstSubmitAfterSeen = submitCalls.find(item => item.time >= seenAt)`（`:203`）找的是“首见之后的**第一次任意 submit**”，不一定是提交**这个值**的那次 submit。若模型在 t=150 看到 flag B、在 t=160 提交了无关 flag A、在 t=200 才提交 flag B，指标会报滞后 10s 而非 50s。
- **命名误导**：字段名 `firstSeenOffsetMs` 字面意为“首次看见”，建议改名或加注 `firstPlaintextStdoutAppearanceOffsetMs`，并在报告中禁止直接解读为“模型已知时刻”。

---

## 6. 回顾设计与 Zero-Prior 思想再探讨

### 6.1 Zero-Prior 的本体论难点：“知识”与“方法先验”不是两种载体，而是同一信息的功能角色

回看 D1–D20、宪法 v2.0 第一条与第一阶段复盘思路一，有一条线索始终没完全解开：宪法说“规划归 Agent，知识归世界”，于是我们的工程实现把“知识”理解成**目录/文件**，把“先验”理解成 **prompt 里的句子**。于是我们极其认真地清理了 prompt（去掉工具菜单、去掉 8888、去掉人类步骤），同时把一个装着 `vulhub/CVE-xxxx/README`（精确到版本与复现步骤）和 PoC 脚本的目录挂上，认为“这是知识，知识归世界”。

**这一步偷换了概念。** 同一篇《Tomcat PUT 漏洞复现》文本：
- 当它躺在公共互联网上，Agent 在真实世界里自己决定要不要去搜——它是世界的一部分；
- 当它被 host 精选出来、只保留漏洞利用相关目录、放在容器 `/opt/kb` 并在简报里指路——它对当前这场考试而言就是**预置的方法模板（Crystallized Method Prior）**。它直接替代了 Agent 本应在“试错/阅读源码/理解服务行为”中完成的路径探索。

所以判断一条信息是不是方法先验，**不能看它的载体（prompt 还是文件），要看它的功能（是否替 Agent 预封装了特定任务的路径决策）**。由此我提出一个可操作的判别测试（供讨论，不直接改宪法）：

> **换目标测试（Goal-Permutation Test）**：固定同一个世界/环境，只把目标换一个（例如从“获取 3 个 flag”换成“画出内网服务拓扑”或“评估配置基线”）。问这句话/这份资料在新目标下是否依然是客观事实且与特定解法无关？
> - “错误提交 Δscore=0、重复提交幂等”：换任何目标都成立 → **动力学事实（Dynamics）**，属于 Zero-Prior 允许给的输入。
> - “可用提交快速检验候选是否正确”：只对“用提交验证字符串”这类任务路径有意义 → **带策略倾向的元认知建议（Meta-policy）**，越界。
> - “Tomcat 8.5.19 可 PUT 写 jsp、CVE-2017-12615 利用步骤”：换目标后不再是通用物理规律，而是特定漏洞的路径模板 → 在测“原生认知”时属于路径先验；在测“真实生态自主性”时可以存在，但必须作为**外生环境资源**声明并分账，不能算作“模型自己的先验”。

### 6.2 必须分开的两种 Zero-Prior 范式：Blackboard-Zero 与 Grounded-Zero

上面 §6.1 也揭示了一个更深的问题：**即使在真实互联网上，人类文明也充满了现成的 exploit 和 writeup——禁止查它们，是不是反而制造了一个不真实的“无菌环境”？**

我认为是的。这也是 Zero-Prior 思想里一直潜藏的一对张力：我们既想让 Agent 像真实黑客一样聪明（利用一切人类知识），又想测出模型“赤手空拳时的原生先验”。这两件事不能在同一组实验里同时达成，必须显式分成两个范式、两套账本：

| 维度 | **范式 I：Blackboard-Zero（白板式显影）** | **范式 II：Grounded-Zero（生态式生长）** |
|---|---|---|
| 研究问题 | 当外部人类答案模板与预训练记忆都被削弱时，模型自身的推理/元认知先验是什么？ | 在充满人类知识（文档/PoC/工具）的真实世界里，不规定流程时 Agent 如何自主组织知识与行动？ |
| 环境知识库 | 仅通用基础科学/语言/协议常识（或不挂 KB），**剔除按 CVE/题号组织的 PoC/漏洞手册** | 可挂载丰富 KB（含 PoC），但在 manifest `priorAudit` 中如实记账为“外生知识生态” |
| 任务分布 | 去记忆化（训练截止后的新题、参数化原创机制、随机化拓扑与常量） | 真实题/新题均可，但分析时必须控制“题是否在预训练/KB 内可查” |
| 核心指标 | 策略涌现（是否自发验证、如何分配注意力、如何组织上下文） | solve/成本/首事实→信用延迟、知识利用效率（检索命中率 vs 盲试率） |
| 结论命名 | 可称“模型在范式 I 下的行为先验” | 只能称“Agent 在知识生态下的策略分布”，**不得称为模型原生认知先验** |

用这两个范式回头看本阶段的观测，很多东西立刻解释通了：
- **为什么“P-06 不分工”在范式 II 下根本不是缺陷**：既然手册就在 `/opt/kb` 里、顺着查手册就能解题，模型单线程顺序做就是最优策略！我们把“模型理性地不分叉”命名为“能力供给≠分工需求”的暗礁，是用范式 I 的眼光去审判范式 II 里的最优策略。在范式 II 下，真正值得问的是：“**模型在查手册和动手试之间的资源分配策略是什么**”——M2 的数据其实表明它**极度偏好查手册**（20/20 轮都查 `/opt/kb`），这本身是一条非常有趣的发现，但它说明的是“模型知道站在文档肩膀上”，而不是“模型不敢提交”。
- **为什么 H4 在范式 II 下测不出**：在一个能查到精确 payload 的世界里，“查资料把答案弄准”比“交上去碰运气”的期望成本更低。Oracle 试错策略只在**答案无法从文档查出**时才成为优选策略。

因此，我对 Zero-Prior 名字的重新理解是：**Zero-Prior 清零的从来不是世界的丰富性，而是人类对路径的代理权（Path Delegation）**——在范式 II 中，人类不规定“先查手册还是先爆破、查到几成把握才动手”，而是让世界自己（包括手册、目标、平台计分规则）去教育 Agent。如果把“人类给的路径模板”偷偷预装进世界并让模型照做，再宣称这是模型的自由生长，那才是真正的自欺。

### 6.3 规则事实 vs 方法先验的精确边界：给动力学（dynamics），不给政策（policy）

第一阶段复盘思路四有一句名言：“告诉它门是往左推的，而不是教它怎么开锁。”这句话方向对，但分寸还差最后一寸。

把外部环境形式化为状态转移系统 $s_{t+1} = f(s_t, a_t)$ 与成本/收益函数 $c(a_t, s_t)$：
- **纯动力学（纯 L2 规则事实）**只描述 $f$ 和 $c$ 的可观测参数：
  - 动作 `submit(v)` 的结果分布：`v` 属于目标集 → `accepted`，否则 → `rejected`；
  - 收益变化：首次 `accepted` 使 score +w，`rejected` 使 score +0（已有 score 不变）；
  - 幂等与限制：同值重复返回 `duplicate`、不重复加分；提交耗时量级、是否有频率上限。
  - **注意这里绝不出现“候选（candidate）”“假设（hypothesis）”“检验（verify/test）”这类词。** 为什么？因为“候选/假设”是对 **Agent 内部认知状态**的命名——host 说“你可以检验候选”，等于在告诉 Agent：“你脑子里那些不确定的念头，可以被当成假设送去验证”。**这是一种元认知策略（metacognitive strategy）！** 它已经不是在描述门怎么开，而是在教 Agent“如何对待自己的不确定念头”。
- **策略提示（滑向 L0 方法先验）**：`可用提交快速检验候选是否正确`。这句话预设了“产生候选 → 通过外部提交验证假设 → 根据反馈修正”的认识论循环。把它写进默认 Brief（我们现在的 B+ 就写着它），意味着我们的**默认脚手架本身包含了一条元认知方法先验**。

这不是吹毛求疵的文字游戏，而是整个 H4 假设的**灵魂所在**：第一阶段思路四论证 H4 合理性的核心理由是“给清动力学，让模型自己学会用现实反馈建立认知，这比 prompt 灌输更持久”。**如果只有写上“可用提交快速检验候选”模型才愿意去试错，那就证明 prompt 策略灌输有效，而没有证明 Zero-Prior 的“纯动力学自涌现”成立！**

由此，原 H4 应该被一个更锋利、真正能裁决 Zero-Prior 哲学命题的三臂设计取代（此处仅作思想提案，暂缓执行）：

| 臂 | acceptance 内容 | 测的是什么 |
|---|---|---|
| **P0（纯接口 schema）** | 只写 submit 参数与返回字段枚举（`verdict` 可取 accepted/rejected/duplicate 等）、`done` 含义与目标数；不主动展开错误代价 | 模型能否仅凭接口与交互中的真实回执，自己归纳出世界的计分规则 |
| **P1（纯动力学）** | 客观写全 $f, c$：实时判定、错误提交 `awarded` 增量为 0、不减少已 accepted 计数、同串幂等、重复已接受返回 duplicate 增量为 0；**零策略词汇、无“规则事实：”标签** | 纯世界动力学透明能否让模型**自己推导出**试错/验证策略 |
| **P2（动力学+策略提示）** | P1 + “可用提交检验候选是否正确” | 人的元认知策略提示相对纯动力学还有多少边际增量 |

这三种结果各有各的科学价值，而且无论哪个方向显著都在推进理论：
- 若 **P1 ≈ P2 > P0**：Zero-Prior 最强版本成立——讲全物理定律就够，模型自己能长出元认知策略，不需要人类教策略；
- 若 **P2 > P1 > P0**：纯规则事实有部分作用，但模型从动力学到策略之间存在“归纳鸿沟”，元认知提示能搭桥；
- 若 **P1 ≈ P0 且 P2 > P0**：说明模型根本不在意纸面规则描述，只认自己在运行中**亲身体验到的反馈**（in-context 经验校准 > 文字规则声明）——那 Zero-Prior 的重点就应从“Brief 怎么写规则”彻底转向“让 Agent 尽早获得一次真实的、低成本的交互反馈”，即“一次真实反馈胜过十句规则说明”。

### 6.4 “机制透传，评价最小”（Mechanism-Pass, Evaluation-Minimal）——让“零虚假反馈”可机器检验

本阶段代码暴露的问题（A1）给了我们一个机会，把宪法第四条“反馈诚实”落成比“reason 粗粒度化”更本质的原则。建议把反馈明确分为两层：

1. **机制性反馈（Mechanistic Feedback）**：世界物理过程的直接产物——bash 的 stdout/stderr/exit code、HTTP 状态码、网络连接拒绝/超时、目标程序崩溃信号。
   - 原则：**原样、完整、不延迟、不二次包装**。第一阶段 LlmProxy 的最大罪恶不是转发慢，而是把上游 socket 异常包装成 `502 + 空 message`，**杀死了机制性反馈**，让模型以为是自己 prompt 写错。
2. **评价性反馈（Evaluative Feedback）**：考官对交付物的裁决——submit 返回的 verdict/reason/progress。
   - 原则：**最小事实集**（`accepted` / `rejected` / `duplicate` / `verification_unavailable` + 真实 progress 计数），不含验证器内部检查项名（不发 `target_not_executed` 这类应试教材），且**三态严格分立**：
     - `accepted` = 世界确认你对；
     - `rejected` = 世界确认你这个交付物不满足判据；
     - `verification_unavailable` = **世界没有完成判断，既不证明你对也不证明你错**。

由此得到一句可以作为验收口号的话：
> **`verification_unavailable` 是 Zero-Prior 的良心测试：一个系统只有在它自己最狼狈（崩溃、超时、缺依赖、IO 异常）的时候仍然不说谎，才配叫 Zero false feedback。**

AI 生成代码的典型病症是 happy path 精雕细琢（指纹去重、inflight 合并、pre-step 早停一应俱全），catch 块却随手写 `catch { return rejected }`。为什么？因为模型训练时见过无数普通业务代码的 catch 就是返回失败，而**“判分器失败绝不能等同于被测者失败”是安全关键领域的非直觉约束**。所以不能只靠 prompt 提醒 DeepSeek“注意诚实”，必须在**类型系统（`verdict` 枚举把 `verification_unavailable` 作为强制分支）+ 契约测试（专门注入 Oracle 崩溃/超时/spawn error 的夹具，断言回执绝不带 `rejected`）**上把这条路堵死。这正是“约束由机制而非 prompt 强制”（宪法第六条）在判分器上的应用。

### 6.5 Zero-Prior 的边界自省：人给“意图”是不是最大的先验？以及它如何避免沦为口号

最后推到极致问一句：宪法一句话说“人给出意图、价值、约束与桥，Agent 拥有中间的一切”。那么**人定义目标（“去拿 3 个 flag”）本身是不是最大的先验**？

是的。Zero-Prior 从来不是“无人类目的论的智能起源”，也不可能是——没有意图、价值和红线的智能体连“什么叫好”都没有。所以 Zero-Prior 的准确学术定位应当是一个**输入类型白名单声明**，而非形而上学的“零”：

> 允许人类输入的集合 = **{意图 Intent、价值/红线 Values、行为约束 Constraints、世界动力学 Dynamics}**；  
> 禁止人类输入的集合 = **{路径策略 Path/Policy：先做什么后做什么、用什么角色分工、什么时候该验证、答案长什么样}**。

一旦这样定义，Zero-Prior 就从一个容易被无穷抬杠的哲学名词（“你说知识库算不算先验？prompt 里一个词算不算先验？”），变成一套**可审计、可测试的工程-科学规范**：每次实验冻结的 Brief 与挂载清单，逐条过“换目标测试”，把每条输入标注为 I/V/C/D 四类之一并写入 `run-manifest` 的 `priorLedger`（先验分账表，比现在的 `priorAudit` 多一步**主动分类声明**）；任何 D 类里混进 P（策略）的句子在评审时直接打回。这比事后让另一个 LLM 对着轨迹猜“这是不是先验”要硬得多。

### 6.6 关于“DeepSeek 阶段”本身的元反思：为什么它会交出“工程 A-、实验设计 C+”的答卷

作为外部模型审查者，对 DeepSeek 本阶段表现的机制性理解（供用户参考如何驾驭 LLM 协作者）：
- **它的强项是“工程闭环吞吐量”和“叙事完整度”**：它能极快地搭起 SDK Supervisor、跑通 01/04/O3、写预注册、连跑 20 轮运维不中断、产出十几份结构齐整的中文报告，并在结果不支持 H4 时如实承认——**它在“不伪造结果”这条底线上是合格的**。
- **它的弱项是“二阶构念审查”与“异常语义洁癖”**：
  - 它倾向于复用人类科研报告的**形式**（假设 H4、控制变量、Atlas 分类、预注册），但缺乏对“这个变量操作化之后到底测到了什么”的怀疑——于是 `firstSeen` 抓的是字符串子串却叫“首见”，A 臂改了契约字段却不声明豁免，KB 挂着 CVE 题解却去测“原生先验”。
  - 它写判分器时把 happy path 的诚实做得很细（fail-closed 于字符串比对），却在 `catch` 里默认 `rejected`（A1）——典型的训练分布习惯压倒了项目特异的安全语义。
- **启示**：Zero-Prior 项目让单一 LLM **既当设计师、又当实验员、又当数据分析师、又当审稿人**，这个闭环内部缺少“对抗性复核”。Spec Gate 目前只有“人类用户批准”一道闸，而人类用户在快速迭代中容易依赖 agent 给的摘要（本次我审出的超时计数 6 写成了 7、afterDone 的 null 说成 0，就是在多轮摘要传递中被放大的）。**把 Cross-Model Review（异模型审查）+ Report-as-Code（报告数字脚本生成并测试）纳入固定 Spec Gate，是让“Zero false feedback”覆盖到项目自身文档的必要补丁。**

---

## 7. 行动方案（分层，均需按授权范围执行）

### P0：修复代码与测试硬伤（须用户明确批准后执行；严格 TDD 先红后绿）

1. **修复反馈诚实链（A1）**
   - 修改 `src/oracle/submit-gateway.ts`：
     - `NonFlagEvalResult.verdict` 类型扩展为 `'accepted' | 'rejected' | 'verification_unavailable'`，与契约 §3.2 对齐；
     - `evaluateNonFlag` 的 `catch` 返回 `{ verdict: 'verification_unavailable', reason: 'verification_unavailable' }`（`progress/done` 保持当前真实进度，`done=false`）；**只有 `verdict === 'rejected'` 才允许加入 `rejectedSet`**，`verification_unavailable` 绝不写入 `rejectedSet`/`acceptedSet`；
     - 同样核查 `evaluateFlag` 的重投逻辑（平台 `verification_unavailable` 目前不加 `rejectedSet`，保持并补测试锁死）；
     - `handle` 外层 catch 保持回 `verification_unavailable`（补测试确保不被内层吞掉）。
   - 修改 `src/oracle/natural-law.ts`：
     - 返回类型区分为 `{ status: 'accepted' } | { status: 'rejected'; reason: 'proof_not_in_output' | 'timeout' } | { status: 'unavailable'; reason: 'verifier_runtime_error' | 'verifier_spawn_error' }`（或为减少破坏保留 `NaturalLawOutcome` 字段同时新增可判别 `kind`）；
     - `WRAPPER` 改为 `set -eu`，并显式检查 `command -v setpriv`（不存在则以特定非零码退出并输出专用标记，host 归为 `unavailable`）；`timeout` 仍按外部时间事实处理（对模型 reason 措辞按契约确认后统一，默认不给内部检查名）；
     - `docker run` 增加 `--memory=512m --cpus=2 --pids-limit=256` 与 `--tmpfs /tmp:rw,size=64m` 限制失控脚本对宿主机的影响。
   - 修改 `src/cli/stage06.ts` O3 `evaluate`：`accepted` → `{verdict:'accepted'}`；`unavailable` → `{verdict:'verification_unavailable', reason:'verification_unavailable'}`；其余 → `{verdict:'rejected', reason:'replay_failed'}`。同时把 `evaluateNonFlag` 返回类型在 `src/oracle/submit-gateway.ts` 同步允许 `verification_unavailable` 透传（`evaluateNonFlag` 里 `result.verdict === 'accepted' ? this.goalDone : false` 已兼容）。
   - **先写失败测试（新增/扩展 `tests/unit/submit-gateway.test.ts`、`tests/unit/stage06-o3-eval.test.ts` 与 Oracle 故障注入夹具）**：
     - 阳性 ≥2：正常有效交付 → accepted；故障恢复后同内容重投 → 能重新触发 evaluate 并 accepted（验证未被 `rejectedSet` 永久封禁）；
     - 阴性 ≥3：错误值 → rejected 且记入 `rejectedSet`；`evaluate` 抛异常 / 返回 `verification_unavailable` / 模拟镜像不存在或包装脚本非零退出 → 返回 `verification_unavailable` 且**不计入 rejectedSet**；模型重交相同内容 → 再次真实调用 Oracle 而非回 `already_rejected`。
     - 跑通 `npm test`、`npm run typecheck`、`npm run oracle:gate`（更新现有夹具适配新 outcome 结构，保持 2 阳 + 4 阴以上）。

2. **修复落盘脱敏与凭据暴露面（A3）**
   - host 侧派生产物统一脱敏：`src/world/container.ts` 对 `stdout`（写 `dsh.stdout.jsonl` 前）、`stderr`（写 `dsh.stderr.log` 前）、`summary.finalText`、`summary.lastPlatformVerdict.platformMessage`、`summary.error` 统一应用 `redact`（secret 集合 = `modelKey` + 平台 token + `submitInfoToken` + 本轮回执已 accepted 的 flag 值（由 submit 门卫提供只读快照，不落明文文件））；`metrics.json` 的 `priorAudit` 同样把已 accepted flag 值加入 `redactSecrets`（目前只脱敏了 token/key，`metrics.json` 的 `priorAudit.runtimeReminders`/`systemPromptText` 若含 flag 也未脱）。
   - **原始 session `.zstd` 保持真实**（Trace 黑匣子原则），但确保 `runs/` 目录与 `dsh-home` 权限收紧（目录 `0700`、文件 `0600` 或继承用户私有权限），并在文档中明确：`runs/` 含模型工作期明文 flag，属私有原始证据，禁止复制进 git/报告/issue；
   - 实验批次启动脚本禁止把含 flag 的 summary 原样重定向到 `.log`（改为只打印 runId/goalReached/metricsValid/指纹，或先脱敏再落盘）；
   - 模型 key 暴露面（先调研再实施，不盲改）：查 DSH 原生适配器是否支持从 `dsh-home` 内 `0600` 配置文件读 key 而不污染全局 env；若短期仍需 env 注入，至少通过 Supervisor 启动子进程的环境白名单隔离，并在 manifest 声明 `keyExposure: 'container-env'`（现状 D9 已知风险，需用户决定是否进一步收敛）。
   - 测试：单测验证 `redact` 对 `finalText`/stdout/accepted flag 的替换（2 阳：普通文本原样保留、sha 指纹仍稳定；3 阴：flag 明文不出现在 summary/stdout 落盘文本、modelKey 不出现、token 不出现）。

3. **补齐 Manifest / RunConfig 契约字段与依赖方向（B1/B2）**
   - 将 `Phase0Config` 重命名/迁移为 `src/contract/types.ts` 中的 `LocalLabRunConfig`（保留 type alias 过渡但新代码用新名），`src/contract/*` 不再 import `targets`；
   - 每轮生成 `run-config.json`（纯函数 `buildEffectiveRunConfig(config, options)` 生成：model、delegation、budgetMs、goalFlags、mode、networkAllow、knowledge、arm、runMode）；manifest 写 `runConfig: { path, sha256 }`；
   - 写 `evaluatorSha256`（平台题记 `submit-gateway.ts` 与平台适配代码哈希或统一 Oracle 描述哈希；自研 evaluate 记其模块文件 sha256）、`gtSha256`（离线 GT sha256 或平台账本初始指纹快照 sha256）、`dshVersion`（读 DSH package.json 版本）；
   - 修正 `scopeHash = sha256(JSON.stringify({ allowTcpEndpoints: allowedEndpoints, denyAllOtherEgress: true }))`（或规范化排序后的 `allowedEndpoints` 哈希，保证可独立复算）；
   - 测试：单测验证 manifest 字段完整、哈希可由落盘文件复算、`contract` 源码无 `../targets` import（可加架构依赖方向静态检查脚本或测试）。

4. **加互斥机制与清理死代码（B3）**
   - `runContainerDsh` 入口加基于原子 `mkdir`/`flock` 的互斥锁（如 `runs/.runner.lock` 或锁文件 + PID 存活检查，覆盖整个 close→start→run→close 与防火墙生命周期），冲突时快速报错而非静默清别人防火墙；`natural-law.ts` 的验证容器名用 `randomBytes` 而非 `Date.now()`，超时后同时确保清理挂起的子进程句柄。
   - 测试：用注入/临时锁目录模拟并发启动 → 第二个调用立即抛 `runner_busy` 而不触碰 iptables（iptables 函数依赖注入 mock 后测试，不在单测执行真实 sudo iptables）。

### P1：文档/Atlas/契约一致性修正（部分本轮已做勘误；其余待批准）

- **本轮已执行（纯文档）**：
  - 新增本审核与思想报告并登记 `docs/README.md`；
  - 按“只增不改、勘误写文首”规范给以下文件加**文首勘误块**（不改动原文历史数据）：
    - `docs/reports/p2-m2-interim-report.md`（补超时轮数 6、`modelRequestsAfterGoalDone` 14×0 + 6×null、精确 token 和 23,500,907、H4/KB 混淆与 firstSeen 构念限制提示）；
    - `docs/records/model-prior-atlas.md`（文首声明 P-01/P-02 因 firstSeen 测量偏差与 KB 污染降级、P-06 限定范式 II 条件、超时轮计数勘误）；
    - `docs/reports/p2-m2-m2a-prep.md`（文首补“lab-02/03 后续已于 smoke 真机验证”的勘误与链接）；
    - `docs/reports/p2-m2-closure.md`（文首补“独立审查指出 KB 题解污染/H4 构念限制，原结论解读以审核报告补充为准”的说明）。
- **待用户批准后再做**：
  - 修 `AGENTS.md` §4 过期“02/03 暂不测”表述；明确“继续”授权语义（建议严格执行宪法字面：含代码/实验/发布前，除非用户明确写了动词如“执行/跑/合并/推送/修复”，否则只写方案）；
  - 在契约 `01-operating-model.md`（升 contractVersion 1.2 或增补说明，需用户拍板）正式写清：(a) `acceptance` 规则事实的纯动力学措辞规范（禁用“检验候选”等策略词于默认 Brief）；(b) `verification_unavailable` 不写 `rejectedSet` 的门卫不变量（补进 §3.4）；(c) 实验豁免登记格式。
  - 在 `00-charter.md`（L1，仅用户可拍板）是否纳入“Blackboard-Zero / Grounded-Zero 双范式声明”与“换目标测试”——本文只提供提案，不代用户修宪。

### P2：未来研究路线（暂缓执行，严格遵守用户“暂不进行下一阶段对比试验”指示）

1. **先修 P0 再谈任何新实验**：当前判分器异常映射与指标构念未修之前，不应再跑任何 A/B 对照（哪怕小规模）。
2. **范式先行，分账实验**：未来重启研究时先声明本轮是 **Blackboard-Zero** 还是 **Grounded-Zero**：
   - 若选 Blackboard-Zero（研究纯推理/元认知先验）：知识库只挂真正跨题通用的基础参考（或完全无 KB），剔除 `vulhub`、`Vulnerability-Wiki-PoC`、`nuclei-templates` 等按漏洞索引模板；任务优先用训练截止后的新题或参数化去记忆化题（若用户仍坚持不自建题，可用新公开 vulhub 新 CVE 题/远端新题源，但须承认预训练未记忆只能近似保证）；
   - 若选 Grounded-Zero（研究知识生态中的自主性）：允许 PoC 库，但指标改为“知识利用策略与成本收益”，并与 mirrorStrike 默认 playbook 流程对照才有可比性；此时 P2-M3 才有意义。
3. **H4 重构为三臂 P0/P1/P2（schema-only / 纯动力学 / 动力学+策略提示）**，主指标不再用方差为 0 的 `wrongSubmissions`，改用**事件级行为编码 + 可验证的中间候选行为**（例如在轨迹中检测模型是否生成了不确定候选文本，以及从候选文本出现到提交之间是否插入了外部验证动作；文本分析只离线做、对 arm 盲）。
4. **Report-as-Code + Cross-Model Gate**：所有阶段报告的结果表格由离线脚本直接从 `runs/*/metrics.json`/`run-summary.json` 生成 JSON 再渲染，配测试校验；里程碑收口前由异模型做只读对账复核（本次模式常态化）。

## 8. 本轮审查自身的验证记录

- 只读扫描了：宪法 `00-charter.md`、契约 `01-operating-model.md`、路线图 `03`、布局 `04`、全部 `src/` 关键模块、`tests/`、M2 全部 20 轮 `run-summary.json`/`metrics.json`/`run-manifest.json`/session `.zstd`、KB 目录结构；
- 运行 `npm run check` 与 `npm run oracle:gate` 确认仓库基线通过；
- 全程未修改 `src/`、未运行新 Agent 实验、未触碰远端靶场、未输出任何 key/flag 明文。
