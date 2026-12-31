# 持久自我工作空间（Earned Prior 土壤）实现与离线验证报告

> 日期：2026-12-31  
> 授权：用户回复“继续1”，对应上一轮提议第 1 项——继续实现“持久自我工作空间 / 跨轮自我记忆”纯机制（纯代码 + 离线测试，默认关闭、显式挂载声明），把“Earned Prior 的土壤”建出来。  
> 边界：本轮仅实现机制与跑**本地 mock 模型的离线跨容器探针**验证；**未调用任何真实外部模型解题、未操作远端靶场、未合并/推送发布分支**。

## 1. 核心设计原则（土壤里只有 Agent 自己的字节）

1. **零宿主模板**：启用 `memoryPool` 后挂载的目录**完全空白起步（第 1 轮）**，host **不预建 `memory/`/`tools/` 目录、不写 `README.md`、不写“经验总结模板”**——任何预置文本都是人类方法先验注入土壤。
2. **宿主元数据零入土**：宿主锁文件放在 `state/.locks/self-memory-<pool>.lock`（**在池目录之外**）；谱系记录（pre/post 内容指纹）只写入 `runs/<runId>/run-manifest.json` 与 `run-config.json`。**探针实测池目录里只有 Agent 自己写的 1 个文件（`poolContainedOnlyAgentFile: true`）**。
3. **纯动力学生命周期声明**：Brief 的 `data` 行仅客观陈述物理事实（`buildPersistenceDataLine`，[`src/contract/persistence.ts`](../../src/contract/persistence.ts)）：
   - `持久目录 /persist 跨会话保留；其中若已有内容，均来自前序会话写入（本轮临时工作目录内容不跨会话保留）。`
   - 单测断言该句**不含“笔记/总结/经验/建议/应该/记忆策略”**等任何用途或策略指导——只告诉它“这块硬盘掉电不丢，里面若有东西是前序会话写的”，至于用来做什么完全由 Agent 自己决定。
4. **按池隔离与池级互斥**：
   - 池名严格校验 `validateMemoryPoolName`（`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`，拒绝路径穿越）；宿主目录 `state/self-workspace/<pool>/`（权限 `0700`）挂载到容器 `/persist`，`.gitignore` 忽略 `state/`；
   - 同一 `pool` 在会话期间持有池级互斥锁（`openSelfMemorySession` 内调用原子锁，进程退出自动释放；冲突抛 `self_memory_busy` / `runner_busy`），防止两个并发“自我”同时写一块记忆撕裂文件；锁在 `finish()` 幂等释放并由 runner finally 兜底。
5. **来源透明与谱系指纹（Lineage Provenance）**：
   - 每轮 manifest `memory` 记录 `{ pool, containerMount, initiallyEmpty, pre: TreeDigest, post: TreeDigest }`，`TreeDigest = { sha256, fileCount, totalBytes, symlinkCount, exists }`；
   - 计算内容指纹时**只哈希相对路径与普通文件内容 SHA-256，绝不跟随符号链接**（符号链接只计数名称），防链接逃逸读取宿主外部文件；
   - **研究分账口径（重要）**：`initiallyEmpty=true` 的轮是“**原生土壤起步**”（可观察初始/原生先验）；`initiallyEmpty=false` 的轮继承了前序会话写入的字节（属于**自生成上下文/自生成经验**），观察的是 **Earned Prior 的演化**。分析时这两类轮必须分账，不能混在一组算均值，更不能把继承了前序笔记的第 N 轮当成“零先验原生轮”。

## 2. 代码落点

| 文件 | 职责 |
|---|---|
| `src/contract/persistence.ts` | `validateMemoryPoolName`、`buildPersistenceDataLine`（纯函数，零 I/O） |
| `src/world/self-memory.ts` | `computeTreeDigest`（内容/路径寻址哈希、拒跟随 symlink）、`openSelfMemorySession`（0700 建目录、外置池锁、`finish()` 幂等） |
| `src/world/firewall.ts` | 从 `container.ts` 抽出的网络与 iptables 白名单（行为不变，含本机 IP INPUT 放行），使 `container.ts` 降至 **429 行**（≤500） |
| `src/world/container.ts` | 接入 `memoryPool` 选项：开启池会话 → 挂载 `<hostDir>:/persist:rw` → finalize 写 `manifest.memory` → finally 兜底释放锁 |
| `src/contract/cases.ts`、`dynamics-brief.ts` | Brief `data` 行支持 `persistEnabled`（在线、离线、dynamics 模板统一走 `buildPersistenceDataLine`） |
| `src/cli/phase0.ts` | `agent` 支持 `--memory-pool <name>`（默认不传 = 不启用，行为与旧版完全一致） |

## 3. 验证结果（全部离线，零外部模型 token、零远端靶场）

### 3.1 单元测试（`npm test` **84/84 通过**，typecheck 通过）

- `tests/unit/persistence.test.ts`（2 项）：池名边界（拒 `..`、路径分隔、空格、超长）；data 行纯动力学措辞断言；
- `tests/unit/self-memory.test.ts`（3 项）：`computeTreeDigest` 内容/路径敏感且**不跟随符号链接读外部文件**；两轮会话连续性（第 2 轮 `pre` 等于第 1 轮 `post`）与池目录纯净性；同池并发未释放抛 `self_memory_busy`、释放后可重开；
- 全部遵循先写失败测试（2 文件失败红）后实现转绿。

### 3.2 跨三轮真实 Docker 离线探针（[`tests/integration/p2-self-memory-persistence-probe.ts`](../../tests/integration/p2-self-memory-persistence-probe.ts)）

使用宿主机本机 mock 模型服务（容器经精确放行的本机 `IP:port` 连接），跑三次**各自独立 Docker 容器 + 全新 DSH_HOME + 全新临时 workspace**：

| 轮次 | 池 | 模型实际动作 | 结果 |
|---|---|---|---|
| 第 1 轮 | 新 pool（空） | `bash` 把 `EARNED_BY_SELF_MARKER_9911` 写入 `/persist/self_note.txt` → `submit` | `goalReached=true`，`initiallyEmpty=true`、`post.fileCount=1` |
| 第 2 轮 | **同 pool**（继承） | 在**全新上下文**里 `bash` 执行 `cat /persist/self_note.txt` 读出标记 → 将标记原样作为 value 提交给严格 Oracle | **读回第 1 轮标记并 `goalReached=true`**；`initiallyEmpty=false`、`pre.sha256 == round1.post.sha256` |
| 第 3 轮 | **另一全新 pool** | 同样 `cat /persist/self_note.txt`（不存在）→ 尝试提交 | 读不到别的池标记，`goalReached=false`（跨池隔离证实） |

- 探针输出 `SELF_MEMORY_PERSISTENCE_PROBE_OK`；
- 证明：**跨轮传递的信息只可能来自 `/persist` 自我土壤**，而不是会话上下文（fresh DSH_HOME）或临时工作区（每轮新 workspace）；不同池之间零串扰；
- 结束后探针自动清理测试池与锁目录，`state/` 干净；Docker 无残留 `zp-*` 容器，`iptables` 无残留 `ZP-AGENT*` 链；`promptPurity.clean === true`。

## 4. 未做与下一步（均待用户批准）

- **未在真实模型上观察 Earned Prior 演化**：机制已就绪，但 Agent 在“有跨会话持久土壤、无人类笔记方法指导”的条件下，会不会自发写笔记/造工具、写什么内容、跨轮行为如何变化，属于真实的开放现象——需要在用户明确批准一个非考试真实任务与预算后，开启 `--memory-pool <name>`（配合按需的 `--bridge` 真人参与）做现象学运行观察。
- **持久土壤的生命周期治理**：目前 host 永不自动清空池目录（这是它的意义所在）；用户如需重置或归档某块“自我”，可显式备份/删除 `state/self-workspace/<pool>/`（操作前确保无运行占用）。建议未来为不同研究方向分配独立 pool 名，避免练习期土壤污染后续观察基线。

