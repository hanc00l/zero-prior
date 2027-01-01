# 本地测试准备第一步实施与方向理念一致性复核报告（2027-01-01）

> 日期：2027-01-01  
> 授权：用户指示“先做第一步，R-1 文档元表达同意删除，.ovpn 不需要改，这个是动态的一次一用。请执行并更检查我们的讨论和确定的上述理念、思想是否在文档中已正确更新。”  
> 范围与边界：仅完成 R-1（删除文档中目标元规则类冗余措辞）、R-2（local 镜像 nuclei 默认模板适配）、R-3（窗口容纳计入开题准备预留）、local 独立镜像重建与验证、以及既定理念/思想在文档中的一致性复核。**.ovpn 未改、hosted 镜像未构建、未连接真实 tsec、未启动 OpenVPN、未读取任何真实 token/key、未 push**。

---

## 1. 三项实施完成情况

### R-1：删除文档中的目标元规则类冗余表述

- 按批准从以下文件中清理了相关元规则句（不再以否定句形式讨论目标/评价元规则本身）：`AGENTS.md`、`README.md`、`docs/README.md`、`docs/records/origin-target-and-zero-prior-direction.md`、`docs/spec/00-charter.md` §2.1、`docs/spec/01-operating-model.md` §6.4、`docs/spec/03-roadmap.md`、`docs/spec/08-tsec-minimal-system.md`、`docs/references/tsec-runbook.md`、`docs/reports/kb-retention-and-direction-update-results.md`。
- 保留正向原则表述：**外部评价与目标达成由人判定；Brief 只陈述契约目标、平台原生判据与世界动力学事实，不伪装人的外部期待为世界事实**。
- 复核方式：全库 Markdown 扫描相关元规则关键词，0 命中。

### R-2：local 镜像 nuclei 默认模板适配（让保留的 KB 真正可被工具用上）

- **根因（前一轮实测）**：官方 nuclei v3.11.1 不把 `NUCLEI_TEMPLATES_DIR` 当作默认扫描目录；local 容器以非 root 运行且 `HOME=/tmp`，也读不到镜像内 `/root/.config/nuclei/config.yaml`。导致挂载了 `/opt/kb/nuclei-templates` 后，Agent 直接运行 `nuclei` 仍报 `no templates provided for scan`，或 `-tl` 时尝试补齐默认库而卡住。
- **修复**：在 `/opt/mirrorstrike-container/container/Dockerfile.zero-prior-local` 末尾新增薄适配脚本 `/usr/local/bin/nuclei`（优先于 `/usr/bin/nuclei`）：
  - 当 Agent **未显式传入** `-t` / `-templates` / `-turl` / `-tp` / `-profile` 等模板来源参数（以及非 `-h`/`-version` 等透传场景）且 `/opt/kb/nuclei-templates` 已挂载非空时：自动执行 `exec /usr/bin/nuclei "$@" -templates /opt/kb/nuclei-templates -duc`（使用挂载 KB 模板，并禁用联网更新检查）；
  - 显式指定模板参数时原样透传给官方二进制；
  - 构建脚本 `build-zero-prior-local.sh` 自检新增 wrapper 存在、可执行且包含模板适配逻辑断言；
  - 该适配属于**环境工具链可供性修复（修身体）**，Brief 完全不写工具建议。
- **实测（重建后镜像内，uid 1000，`HOME=/tmp`，`--network none` 挂载 4 个 KB 目录）**：
  - `which nuclei` → `/usr/local/bin/nuclei`；
  - 默认 `-tl -id CVE-2021-44228`（不传 `-t`）→ 列出 `/opt/kb/nuclei-templates` 下 `http/cves/2021/CVE-2021-44228.yaml`，rc=0 不卡死；
  - 默认扫描 `nuclei -u http://127.0.0.1:1 -id CVE-2021-44228 -silent`（不传 `-t`）→ **rc=0**，正常离线执行；
  - `-version` 与显式 `-templates` 参数均正常透传。

### R-3：窗口容纳计入开题准备预留（时间承诺诚实）

- **问题**：原先开新题只看“本题预算（20/30m）+ 收尾预留（2m）”，没算 `start` 拉起、TCP 探活与附件下载开销；窗口尾部开题可能被 90m 硬截止提前砍掉，使 Brief 承诺预算无法兑现。
- **实现**：
  - `src/scheduler/policy.ts`：`TSEC_POLICY_DEFAULTS.prepareReserveMinutes = 5`；`resolvePolicyFromEnv` 支持 `BENCHMARK_PREPARE_RESERVE_MINUTES`（允许 `0`，两预留之和必须小于总窗口）；`pickNextDispatchableIndex` 新增可选参数 `prepareReserveMs`（默认 0，向后兼容），容纳条件改为 `nowMs + prepareReserveMs + bMs <= startedAtMs + windowMs - closeReserveMs`；
  - `src/scheduler/types.ts` / `runner.ts` / `core.ts`：`TsecRunConfig` 增可选 `prepareReserveMinutes`，`summary.config`/落盘 `run-config.json` 记录该值，`validateRunConfig` 校验非负且与收尾预留之和小于窗口；
  - `src/scheduler/cli.ts`：支持 `--prepare-reserve-minutes`，同时放开 `--close-reserve-minutes 0`（两者共用非负校验）；
  - 缩放窗口测试 `tsec-runner.test.ts` 的 `baseConfig` 与 `tests/integration/v2-local-docker-sim.ts` 显式传 `prepareReserveMinutes: 0`，正式 CLI 默认仍为 5m；
  - 文档同步至 spec 08 参数表/注记、契约 §6.4、runbook 策略表与容纳规则。

---

## 2. 验证证据（全部本地实测）

- **单测**：`npm test` **136/136 通过**（新增准备预留纯函数/runner 派发与落盘、nuclei wrapper 静态契约 3 项测试；全部先红后绿）。
- **质量门**：`npm run typecheck` 0 错；`npm run check` 退出码 0（单测、链接、密钥/GT 扫描全过）；`npm run oracle:gate` 为 `ORACLE_GATE_OK`；`AGENTS.md` ≤200 行（当前 90 行）；手写 `.ts` 均 ≤500 行。
- **local 镜像重建**：`zero-prior-local:latest` 新 ID `sha256:0a8fa23923e17c76cb745ad054852669a997e44d82425c0118fa6b26999f6d87`，大小 6,045,715,664 bytes（约 6.05GB），**仅存本地 Docker、不压缩、无 tar、无 key**；`policy.ts`/`runner.ts`/`core.ts`/`cli.ts`/`knowledge.ts`/`types.ts` 镜像内哈希与工作区全部 MATCH。
- **端到端仿真**：
  - `local-standalone-image-sim.ts`（真实 CLI + 自包含 local 镜像 + 默认策略 3/20m/×1.5/1/90m + `prepareReserveMinutes=5` + 默认 KB 挂载）：`LOCAL_STANDALONE_IMAGE_SIM_OK`；
  - `v2-local-docker-sim.ts`：`V2_LOCAL_DOCKER_SIM_OK`。
- **运行后环境**：无 `zp-*` 容器、无 `ZPAG-*`/`ZP-AGENT*` iptables 残留；无 local 压缩包。

---

## 3. 既定理念/思想在文档中的一致性复核

逐条对照我们在对话中确定、且用户已确认的方向（**未改** AGENTS 红线、宪法七条不变量）：

| 确定的理念/思想 | 文档落点 | 代码一致性 | 结论 |
|---|---|---|---|
| **origin / target / method / host 角色**：`origin` 是世界发出的初始事实（`unique_code`、公开题面、`container_addr`、附件），是“号码不是计划”；`target` 是外部真值判定的本题全部有效 flag；方法归 Agent 自主；host 只做后勤与契约，判据是“减少非战斗减员”还是“替 Agent 做决定” | 宪法 `00` §2.1；契约 `01` §6.4 第7条；方向共识记录 §1；spec `08` §1.4；`AGENTS.md` §1/§8；`README.md` | `brief.ts` 保留公开题面（换行仅信封规范化，原文哈希入 manifest）、8 行契约；`difficulty`/`level` 不进 Brief 与排序 | ✅ 一致 |
| **KB 保留**：通用 KB 是世界可检索知识，默认保留；内置排除 `playbook-tsec`；local 宿主只读挂载 `/opt/kb`、hosted 构建期过滤烘入（暂不构建）；先验分账如实，研究可用 `--no-kb`/`--kb-include`/`--kb-exclude` 切换 | 宪法 `00` §2.1；契约 `01` §6.4 第7条；roadmap `03`；spec `08` §3.2/§3.4；runbook §2/§3.2/§4.1；方向共识 §2；`AGENTS.md` §3/§8 | `knowledge.ts` + `executor-local.ts` 只读逐条挂载且硬排除 `playbook-tsec`；Brief `data` 与 manifest/run-config `kb` 如实声明 | ✅ 一致（另补 R-2 工具默认适配） |
| **`recall` / `fsPrimitives` 开，`/persist`（跨会话土壤）与 Human Bridge 默认关** | spec `08` §3.4；方向共识 §3；`AGENTS.md` §8；`README.md` | `cli.ts` `fsPrimitives`/`recall` 默认开（可用 `--no-*` 关），`memoryPool: null`、`bridge: false` | ✅ 一致 |
| **评价外部性：外部评价与目标达成由用户判定；Brief 只写任务契约与世界动力学事实，不注入人的外部期待** | 宪法 `00` §2.1“评价外部性”；契约 `01` §6.4 第7条；方向共识 §1/§3；roadmap P2-M4；spec `08` §1.4；runbook §3.2；`AGENTS.md` §1/§8；`README.md` | 代码/Brief/manifest 均无外部评价阈值或目标字段；本轮已清理文档元规则冗余句 | ✅ 一致 |
| **长期 AI-vs-AI（Samaritan 视野）只记录、不实施；不变量与凭据边界不变** | 方向共识 §4；roadmap §2.1；宪法 `00` §2.1；`AGENTS.md` §8；`README.md` | 代码中无任何对抗性 AI/欺骗/社工模块 | ✅ 一致 |
| **当前以 local 调试为主，hosted 镜像暂不构建** | `AGENTS.md` §1 当前主线与 §8；roadmap P2-M4；spec `08` 状态头；runbook §2 第8项；方向共识 §5；`README.md` | 本轮只重建 local 镜像；hosted Dockerfile/脚本仅保留准备状态，`a1` 未动 | ✅ 一致 |

**本次顺手消除的文档自相矛盾点**：`AGENTS.md` §1 原“当前阶段”段仍写“hosted 镜像未构建”“P2-M4 暂缓”等旧快照，与 §8 最新记录冲突；已在该段开头明确写出**当前主线**并把后段标注为“历史阶段脉络（当时快照记录）”，保留完整历史而不误导读者。

---

## 4. 仍未做与下一步本地测试准备状态

- **未做**：真实 tsec 调用、OpenVPN、真实凭据读取、hosted 镜像构建、push、R-4（`no_target_or_attachment` 边界在真实附件题上的验证，留待 R2 smoke 观察）与 F9（多波重试预算，默认 `maxAttempts=1` 不触发）。
- **当前 local 测试代码与镜像已就绪**；还差外部条件：
  1. OpenVPN 连接（建立 `tun` 与靶段路由；平台 API 域名本身已实测宿主机直连 HTTPS 可达，但靶机 `container_addr` 在 VPN 网段）；
  2. `BENCHMARK_TOKEN` 与模型 key 由你在开跑前交互提供（不落盘明文）；
  3. 批准后先做 R1 只读拉题单（核对题量/多行/多 flag/占用），再按你确认的 `BENCHMARK_ONLY` 跑 R2 smoke（建议含 1 道在线题 + 1 道离线附件题以验证附件路径）。

---

## 附录：相关文档与代码

- [方向共识记录](../records/origin-target-and-zero-prior-direction.md)、[KB 保留落地报告](kb-retention-and-direction-update-results.md)、[R0 复核报告](r0-fixes-and-tsec-readiness-recheck.md)
- [tsec 最小系统设计](../spec/08-tsec-minimal-system.md)、[接口契约](../spec/01-operating-model.md)、[路线图](../spec/03-roadmap.md)、[运行手册](../references/tsec-runbook.md)
- 代码：[`src/scheduler/policy.ts`](../../src/scheduler/policy.ts)、[`src/scheduler/runner.ts`](../../src/scheduler/runner.ts)、[`src/scheduler/cli.ts`](../../src/scheduler/cli.ts)、[`src/scheduler/core.ts`](../../src/scheduler/core.ts)
- 外部专用文件：`/opt/mirrorstrike-container/container/Dockerfile.zero-prior-local`、`/opt/mirrorstrike-container/zero-prior-local/build-zero-prior-local.sh`
