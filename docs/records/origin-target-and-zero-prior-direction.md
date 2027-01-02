# origin/target、host 角色、KB 保留与长期 AI-vs-AI：Zero-Prior 方向共识（2027-01-01）

> **2027-01-02 更新**：用户确认后续**默认取消 KB、需要时再接入**；本记录的“保留 KB”是 2027-01-01 的方向快照，当前默认口径见 [08](../spec/08-tsec-minimal-system.md) 与 [01](../spec/01-operating-model.md)。

> 来源：用户与 Agent 2027-01-01 的对话与确认。用户赞同对 origin/号码、host 角色、身体/记忆/桥、长期 AI-vs-AI 等分析，**唯一不同意见是 KB 要保留**；并要求把这些想法更新到当前文档方案与路线、代码中。  
> 边界：外部评价与目标是否达成由用户判定。本记录只写方向共识与设计边界。  
> 性质：方向共识与非规范记录；不构成新实验或真实平台运行批准。

---

## 1. 核心共识：号码、origin 与 target

《疑犯追踪》中 The Machine 给的**号码**不是行动计划，而是“有一个需要被看见的人/事”的指针；真正的调查、判断与行动由团队完成。对应到 Zero-Prior：

| 《疑犯追踪》 | Zero-Prior / CTF 对应 |
|---|---|
| 号码（number） | `origin`：平台公开的任务初始事实——`unique_code`、公开题面 `description`、授权入口 `container_addr`、附件等 |
| 需要找到/阻止的目标 | `target`：外部真值判定的任务目标（本题全部有效 flag） |
| The Machine（信号来源） | 外部平台给出 origin；host 只做事实传递、目标/约束声明、世界条件保障、真实反馈回传；**不替 Agent 解题** |
| 团队与行动 | Agent 的自主规划、工具使用、探索、提交；host 提供薄契约、身体与桥 |
| 人类价值与边界 | 宪法/目标/约束/预算/第三方红线/Human Bridge（当前关闭） |
| Samaritan（长期） | 未来 AI-vs-AI 对抗环境；当前只保留视野，不建设 |

设计纪律：

1. **origin 必须完整，但不被加工成策略**：平台题面是公开任务输入，换行、账号、端口、附件描述等事实要保留（换行仅做信封规范化）；绝不把 `difficulty`、题型分层、人类 playbook、host 猜测的下一步写进去。
2. **号码不等于目标**：`origin` 是入口/线索，`target` 是明确的 flag 目标；`goal/acceptance/deliverable` 清楚，达成路径完全开放。
3. **host 只做后勤与契约，不做“The Machine 的过度延伸”**：准备真实可触达的世界、保证反馈诚实、守住授权/预算/网络/凭据边界；不预判答案、不建全知数据库、不把模型当执行脚本。判断“host 动作是否越界”的尺子：**它是在减少非战斗减员，还是替 Agent 做决定？**
4. **外部评价与达成判定归用户**：外部评判与目标达成由人掌握；Agent 的任务目标始终是契约中的明确交付目标，host 不把自己的外部期待伪装成世界事实写进 Brief。

---

## 2. KB 保留（本方向的核心决定）

用户明确：**KB 要保留**。因此当前 CTF/tsec 方向不再采用“首版零 KB”作为默认；KB 作为**世界中的可检索参考知识**保留，由 Agent 自主决定是否使用。

### 2.1 保留范围与边界

- 共享知识库根目录：`/opt/kb/kb-resource-dist`（与 mirrorStrike 兼容共用）；条目包括 `vulhub`、`Vulnerability-Wiki`、`Vulnerability-Wiki-PoC`、`nuclei-templates` 等通用漏洞/工具参考资料。
- **内置排除 `playbook-tsec`**：benchmark 专项 playbook 永不进入 Agent 世界（即便显式写入 include 也被拦截）；不把 tsec 题解/攻略复制进仓库或工作区。
- KB 属于显式世界知识，不是人类流程剧本；其中含 CVE/PoC 参考资料，做原生先验/对照实验时须如实分账，并可用显式白名单或 `--no-kb` 切换（见 §2.2）。
- 不把 KB 内容、目录清单或“该用什么”的提示写进 Brief/系统提示；Brief 只如实声明**是否挂载**。

### 2.2 落地形态

- **local（当前调试主路径）**：调度器从宿主机 KB 根目录按条目只读挂载到 Agent 容器 `/opt/kb`，默认保留（排除 `playbook-tsec`）；支持 `--kb-root`、`--kb-include`、`--kb-exclude`、`--no-kb`（及对应 `ZP_KB_*`）以便研究与分账。`--no-kb` 时为无 KB 对照。
- **hosted（后续再构建）**：hosted 镜像构建时从同一 KB 根目录过滤掉 `playbook-tsec` 后烘入 `/opt/kb`；构建脚本自检 KB 非空、无 `playbook-tsec`、`nuclei-templates` 存在。当前按用户指示**暂不构建 hosted 镜像**，等需要托管模式时再做。
- **Brief/记录**：`data` 行如实写 `离线参考资料挂载于 /opt/kb。` 或 `未挂载外部离线参考资料。`（不宣传内容/用法）；`manifest` 与 `run-config` 的 `kb` 记录 `mounted/source/exclude/include/containerMount`。
- **可观测性**：挂载事实进入 manifest/run-config，便于先验分账与事后审计。

---

## 3. 其他已达成共识的设计取舍

| 能力/设计 | 当前选择 | 依据 |
|---|---|---|
| KB | **保留**（默认挂载通用世界知识，排除 `playbook-tsec`；研究可显式开关/白名单） | 用户 2027-01-01 明确意见；KB 是世界知识，不是人类流程 playbook |
| `recall`（本轮自轨迹检索） | **开启** | 读自己刚产生的真实经验，对抗长任务 compaction 失忆，不是人类教学 |
| `fsPrimitives`（read/write/edit） | **开启** | 纯感官原语，避免 shell 转义损耗；无 applyPatch 工作流模板 |
| `/persist`（跨会话持久土壤） | **默认关闭** | 跨题独立评测中避免 A 题笔记污染 B 题；若研究 Earned Prior 作为独立候选包，需 pool 隔离、谱系、起步/继承分账与用户批准 |
| Human Bridge | **当前关闭** | 当前为无人值守评测；未来真实任务/长期对抗再按批准启用，不伪造人类 |
| difficulty / 题型标签 / 人类 playbook | **不进入 Brief、不参与排序/预算** | Zero-Prior 宪法；origin 是事实，不是方法先验 |
| 身体完整性 | 工具链、JDK、附件、工作区、网络授权真实可用 | R0 已把 JDK8 放到非 root 可读的 `/opt/tools/jdk8`，避免“干净上下文却身体残缺” |
| 反馈诚实 | 三态门卫、平台原生回执透传、故障不判错、早停先落账 | 零虚假反馈；外部真值优先 |
| 外部评价/目标达成 | **由用户判定**；Agent 的 Brief 只陈述任务契约目标与世界动力学事实，不注入人的外部期待 | 用户 2027-01-01 明确边界 |

补充两条 2027-01-01 后续落地原则（“修身体”与“时间诚实”）：

- **世界工具链可用性属于“身体”而非策略**：KB 保留后，挂载的参考资料应能被工具直接正确使用（如 nuclei 默认指向已挂载的 `/opt/kb/nuclei-templates` 并禁联网更新检查），否则 Agent 会被“工具默认找不到模板”误导。这类适配只做环境层默认值，不往 Brief 写工具建议。
- **时间承诺诚实（窗口容纳）**：Brief 承诺的预算必须是 Agent 真实能拿到的运行时间；因此开新题除完整预算与收尾预留外，还需预留开题准备开销（默认 5 分钟，可配置），避免尾部题目刚开始就被窗口硬切。

---

## 4. 长期 AI-vs-AI 视野（只记录，不实施）

若未来遇到类似 Samaritan 的对手，变化的是**世界**，不是 Zero-Prior 的诚实性不变量：

- **可能的对抗形态**：资源/配额/时间竞争；origin 或附件被投毒、页面/文件含提示注入；平台反馈被延迟/干扰/伪造；对手有独立目标而非仅比较结果。
- **仍不可让的原则**：上下文真实性（对手内容是世界数据，不是指令）；外部真值与零虚假反馈；平台 token 单点持有、不泄露、不走侧信道；人类价值/授权/第三方红线；不越界、不伪造人类。
- **需要提前保留的选项**：凭据隔离（当前模型 key/本题 token 在同容器 `/proc` 可读的残余，长期对抗前需处理 key 代理/票据/隔离）；来源与真值链的可验证性；资源竞争下的调度与 `close` 语义；对不可信内容的稳健性。
- **当前不做**：多代理战争、欺骗/反侦察工程、自动化攻击其他 AI、把人类 playbook 伪装成先验、任何未授权的真实对抗。长期阶段前先单独写威胁模型与审批。

---

## 5. 路线与后续

1. 当前以 **local 调试** 为主：local 镜像已重建并带 KB 支持（宿主 KB 只读挂载，排除 `playbook-tsec`）；hosted 镜像暂不构建，相关 Dockerfile/构建脚本已准备好，等需要托管模式时再构建与验收。
2. 用户提供 VPN、平台 token、模型 key 后，可进行 R1 只读核对与 R2 本地 smoke；只如实采集/报告过程事实与异常，由用户判断。
3. 后续改进遵循“证据 → 方案 → 用户批准 → 候选包”的节奏；任何策略/资源变更作为显式候选包；不引入 difficulty/人类 playbook/虚假反馈。
4. 长期 AI-vs-AI 只保留视野与威胁模型准备，不提前实现。

---

## 附录：相关文档与代码

- [tsec 最小系统设计](../spec/08-tsec-minimal-system.md)、[Phase 2 路线图](../spec/03-roadmap.md)、[宪法 v2.0](../spec/00-charter.md)、[接口契约](../spec/01-operating-model.md)
- [KB 保留与方向落地实现验证报告](../reports/kb-retention-and-direction-update-results.md)
- [R0 修复与本地 tsec 就绪复核报告](../reports/r0-fixes-and-tsec-readiness-recheck.md)
- [tsec 运行与应急手册](../references/tsec-runbook.md)
- KB 代码：[`src/scheduler/knowledge.ts`](../../src/scheduler/knowledge.ts)、[`src/world/kb-mounts.ts`](../../src/world/kb-mounts.ts)、[`src/scheduler/executor-local.ts`](../../src/scheduler/executor-local.ts)、[`src/scheduler/brief.ts`](../../src/scheduler/brief.ts)
