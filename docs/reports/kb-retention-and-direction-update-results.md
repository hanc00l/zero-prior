# KB 保留与方向共识落地：实现与验证报告（2027-01-01）

> 日期：2027-01-01  
> 授权：用户赞同 2027-01-01 关于 origin/target、host 角色、身体/记忆/桥与长期 AI-vs-AI 的分析，**唯一意见是 KB 要保留**；并要求把这些想法更新到文档方案与当前路线、代码中。用户同时明确：**分数与目标是否达成由用户判定；项目文档不体现具体分数、不设定分数目标**；**暂不构建 hosted 镜像，当前以 local 调试为主**。  
> 边界：本轮完成 KB 保留的代码/测试/文档/本地镜像重建与本地仿真；**未连接真实 tsec、未启动 OpenVPN、未读取真实 token/key、未 push、未构建 hosted 镜像**。

---

## 1. 本轮落地内容

### 1.1 方向与文档共识

新增非规范记录 [origin-target-and-zero-prior-direction.md](../records/origin-target-and-zero-prior-direction.md)，并同步：

- [宪法 v2.0](../spec/00-charter.md) §2.1 方向诠释（origin/target、KB 作为世界知识、长期 AI-vs-AI 只保留视野、评价外部性；不新增不变量）；
- [接口契约](../spec/01-operating-model.md) §6.4 第 7 条（KB 保留与 origin 事实的可选增量）；
- [Phase 2 路线图](../spec/03-roadmap.md)（2027-01-01 历史项、P2-M4 当前口径、长期 AI-vs-AI 视野只记录不实施）；
- [tsec 最小系统设计](../spec/08-tsec-minimal-system.md)（§1.4 origin/target/host 角色与 KB、§3.2 挂载、§3.4 KB 默认保留、§4 Brief KB 事实、§7 hosted KB、V3 旧建议清理、§9 KB 口径）；
- [目录与架构](../spec/04-project-layout.md)（KB 保留说明）、[范式 I 蓝图](../spec/07-paradigm-I-blackboard-zero.md)（零 KB 臂仍为独立研究设计，不改变当前默认）；
- [tsec 运行与应急手册](../references/tsec-runbook.md)（KB 检查/命令/manifest 字段；不设分数目标，结果由用户判定）；
- `README.md`、`docs/README.md`、`AGENTS.md` 索引与状态同步。

### 1.2 KB 保留的代码实现

| 文件 | 变化 |
|---|---|
| [`src/scheduler/knowledge.ts`](../../src/scheduler/knowledge.ts)（新增） | KB 选项解析（`--no-kb`/`--kb-root`/`--kb-include`/`--kb-exclude` 与 `ZP_KB_*`）；local 解析宿主 KB（默认 `/opt/kb/kb-resource-dist`，缺目录 fail-fast）；hosted 解析镜像内置 `/opt/kb`（含 `playbook-tsec` 时 fail-closed）；`tsecKbMountArgs`、`kbManifestInfo` |
| [`src/scheduler/types.ts`](../../src/scheduler/types.ts) | 新增 `TsecKnowledgeConfig`；`TsecRunConfig` 与 `ExecutorInput` 增加可选 `knowledge` |
| [`src/scheduler/cli.ts`](../../src/scheduler/cli.ts) | local/hosted 分别解析 KB 配置并写入 `config.knowledge`；默认保留 KB，`--no-kb` 可显式关闭（local） |
| [`src/scheduler/brief.ts`](../../src/scheduler/brief.ts) | `data` 行新增 KB 事实：挂载时 `离线参考资料挂载于 /opt/kb。`，未挂载时 `未挂载外部离线参考资料。`；仍保持 8 行与纯度断言；不宣传 KB 内容/用法 |
| [`src/scheduler/executor-local.ts`](../../src/scheduler/executor-local.ts) | 自包含/legacy local 容器均按条目只读挂载 KB 到 `/opt/kb`（调用 `tsecKbMountArgs`，排除 `playbook-tsec`） |
| [`src/scheduler/attempt.ts`](../../src/scheduler/attempt.ts) | 向 Brief 传 `kbMounted`；`run-config` 与 manifest 的 `kb` 改为真实挂载事实；向执行器传 `knowledge` |
| [`src/scheduler/runner.ts`](../../src/scheduler/runner.ts) | `summary.config.kb` 记录真实挂载事实（替换原固定 `{ mounted:false }`） |
| [`tests/unit/tsec-knowledge.test.ts`](../../tests/unit/tsec-knowledge.test.ts)（新增）等 | KB 解析/排除/挂载/Brief/manifest/静态构建门禁测试（详见 §2） |

**默认口径**：KB 保留为默认；`playbook-tsec` 始终排除；local 缺 KB 根目录时 fail-fast，需显式 `--no-kb` 才进入无 KB 对照；hosted 镜像含 KB 由构建脚本控制（当前未构建）。

### 1.3 镜像与构建脚本

- **local**：仅重建本地镜像（不压缩、无 tar），使运行时代码包含 KB 支持；local 镜像本身不烘 KB（由调度器从宿主只读挂载，保持 KB 与镜像解耦）。
- **hosted（仅准备，按用户指示暂不构建）**：`Dockerfile.zero-prior-hosted` 增加 `COPY zp-kb /opt/kb`；`build-zero-prior-hosted.sh` 增加 `--kb-root`（默认 `/opt/kb/kb-resource-dist`），复制除 `playbook-tsec` 外的全部条目，自检 KB 非空、无 `playbook-tsec`、`nuclei-templates` 存在；`NUCLEI_TEMPLATES_DIR` 末尾统一为 `/opt/kb/nuclei-templates`。已更新静态测试；**当前 `zero-prior-hosted:a1` 是旧镜像（无 KB、合成 key），不可送审**，等需要托管模式时重建并复测压缩包 `<3072MB`。
- 外部仓库只改动本项目新增的专用 Dockerfile/构建脚本；原 Dockerfile/原镜像未动。

---

## 2. 验证证据

### 2.1 单元测试与门禁

- `npm test`：**133/133 通过**（新增 6 项 KB 测试 + Brief KB 事实测试 + runner KB 落盘断言 + Dockerfile KB 静态门禁；原 126 项无回归）。
- `npm run typecheck`：0 错；`npm run check`：退出码 0（单测 133、typecheck、文档链接、密钥扫描）；`npm run oracle:gate`：`ORACLE_GATE_OK`；`AGENTS.md` 89 行；手写 `.ts` 均 ≤500 行。
- 新增测试覆盖：KB 默认排除 `playbook-tsec`、CLI/env 优先级、include/exclude/`--no-kb`、local 缺目录 fail-fast、hosted 含 playbook fail-closed/无 KB 返回未挂载、local Docker 计划只读挂载且不含 playbook、Brief 如实声明 KB 且仍 8 行、manifest/run-config/summary 的 `kb` 事实、hosted 构建脚本静态门禁。

### 2.2 本地镜像与仿真

- 重建 `zero-prior-local:latest` 成功：镜像 ID `sha256:f7b83ea9f857004a578040d540348f1114d064c8f4ead43dc4c4a9dc0196ede4`，大小 6,045,712,908 bytes（约 6.05GB）；**不压缩、无 tar、无 key 文件**；构建自检通过；`/opt/kb` 不烘入 local 镜像（由宿主挂载）；镜像内源码哈希与当前工作区一致（`knowledge.ts`/`cli.ts`/`attempt.ts`/`brief.ts`/`runner.ts`/`executor-local.ts` 全部 MATCH）。
- 本地独立镜像端到端仿真：`LOCAL_STANDALONE_IMAGE_SIM_OK`（真实 CLI + `zero-prior-local:latest` + mock 平台/模型；默认 3/20m/×1.5/1/90m；默认 KB 挂载；`promptPurityViolations=0`、`leakedEnvCount=0`、零残留；`siml-a`/`siml-b` 满分早停）。
- 运行后无 `zp-*` 容器、无 `ZPAG-*`/`ZP-AGENT*` iptables 残留；本轮未构建 hosted 镜像、未执行真实 tsec。
- 说明：`NUCLEI_TEMPLATES_DIR=/opt/kb/nuclei-templates` 在 local 镜像 env 中已设置；KB 挂载时该路径存在。

### 2.3 已知边界/风险

1. **KB 含 CVE/PoC 参考资料**（`vulhub`、`Vulnerability-Wiki`、`Vulnerability-Wiki-PoC`、`nuclei-templates`）：按用户意见保留，但属外生世界知识；做原生先验/对照实验时须如实先验分账，使用 `--no-kb` 或 `--kb-include` 白名单并记录。
2. **hosted 镜像未重建**：当前 `a1` 无 KB、仍是合成 key；Dockerfile/构建脚本已准备，R4 需重建、复测 KB 与 `<3072MB`。
3. **模型 key 同容器 `/proc` 残余**：按用户指示复用现有方式、不单独隔离；长期 AI-vs-AI 前需单独评估。
4. **真实平台未验证**：仍无 VPN/token/key；R1/R2 待用户提供外部条件后批准。
5. **未改策略基线/未设分数目标**：3/20m/×1.5/1/90m 不变；项目文档不体现具体分数、不设定评分目标，外部评价由用户判定。

---

## 3. 未做与后续

- **未做**：hosted 镜像构建（按用户指示）；真实 tsec 请求；VPN；真实 token/key 读取；F9/F10 遗留项；长期 AI-vs-AI 任何实现；push。
- **后续**：用户提供 VPN/token/key 后在 local 侧走 R1 只读核对与 R2 smoke（默认 KB 挂载，结果如实报告）；hosted 待需要托管模式时再构建与验收；长期视野另立威胁模型与审批。

---

## 附录：相关文件

- [方向共识记录](../records/origin-target-and-zero-prior-direction.md)
- [R0 修复与就绪复核报告](r0-fixes-and-tsec-readiness-recheck.md)
- [tsec 最小系统设计](../spec/08-tsec-minimal-system.md)、[Phase 2 路线图](../spec/03-roadmap.md)
- [tsec 运行与应急手册](../references/tsec-runbook.md)
- 代码：[`src/scheduler/knowledge.ts`](../../src/scheduler/knowledge.ts)、[`src/scheduler/brief.ts`](../../src/scheduler/brief.ts)、[`src/scheduler/executor-local.ts`](../../src/scheduler/executor-local.ts)
