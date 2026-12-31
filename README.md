# Zero-Prior

> **Zero method prior. Zero false feedback.（零方法先验，零虚假反馈。）**  
> 人给意图、价值、约束与通往现实的桥；Agent 拥有中间的一切；Trace 与外部真值让自由保持诚实。

## 第一阶段已收口（2026-12-31）

第一阶段已完成从架构复盘、Zero-Prior 哲学确立、契约设计到 Kali 容器 + DSH 真实运行的闭环验证：
- 本地渗透靶场用例（1 flag / 3 flags）均达成，并在契约修复后做到 `danglingToolCalls=0`、达标后 `0` 次额外模型请求；
- Stage 0.6 四类离线任务（流量口令、静态逆向、本地 PWN、非安全数据恢复）正式轮 **4/4 n=1 全达成**，最快 33 秒完成静态逆向；
- 观察到模型在受限网络下**自创 JSP TCP-over-HTTP 隧道 + Python 中继**，也观察到模型原生先验导致的“32hex 当 MD5 苦算 10 分钟、不敢用便宜提交验证”现象；
- 同时暴露了 host 自研代理/验证器粘合层的多起 bug（5s 超时断流、strace 验证器假拒绝等），已形成明确的 Phase 2 收敛方案。

## 从这里开始读文档

- **DSH Agent 作业规范（含四条绝对红线与源码 ≤500 行硬指标）**：[AGENTS.md](AGENTS.md)
- **文档总地图**：[docs/README.md](docs/README.md)（`docs/` 已按 `spec/`、`records/`、`reports/`、`references/`、`archive/` 分类；含文档规范与旧路径迁移表）
- **宪法 v2.0（7 条不变量）**：[docs/spec/00-charter.md](docs/spec/00-charter.md)
- **接口契约 v1.1**：[docs/spec/01-operating-model.md](docs/spec/01-operating-model.md)
- **项目目录与架构组织（建议稿）**：[docs/spec/04-project-layout.md](docs/spec/04-project-layout.md)
- **第一阶段总结与第二阶段构想（主复盘文档）**：[docs/records/phase1-retrospective-and-future.md](docs/records/phase1-retrospective-and-future.md)
- **Phase 2 路线图**：[docs/spec/03-roadmap.md](docs/spec/03-roadmap.md)
- **验证报告**：[Stage A](docs/reports/phase0-stage-a-results.md) · [Stage 0.5 与代理修复](docs/reports/phase0-stage05-results.md) · [Stage 0.6](docs/reports/phase0-stage06-results.md) · [P2-M1.0 技术验证](docs/reports/p2-m1-readiness-validation.md)

## 目录与外部资产（摘要）

仓库只放代码、文档、测试、配置模板与 DSH 运行时资产；以下资产**不入库**：

- **共享离线知识库**：`/opt/kb/kb-resource-dist`（与 mirrorStrike 兼容共用；Zero-Prior 默认排除 `playbook-tsec`）。容器内按白名单逐目录只读挂载到中性路径 `/opt/kb`；仓库内不再保留 `kb-clean/` 副本。
- **运行产物**：`runs/`（gitignored）；每轮使用独立 `runs/<runId>/dsh-home`，不复用旧会话。
- **凭据**：模型 key 存宿主机 `~/.dsh/.credentials.yaml` / 环境变量；平台 token 只经 `ZP_TARGET_TOKEN` / `PVLBENCH_TOKEN` / `BENCHMARK_TOKEN` 注入，绝不落盘。
- **本地测试环境（pvlbench）**：远端 `192.168.52.102:8888` 平台 API + 四题（01 web / 02 pcap / 03 reverse / 04 pwn），详见 [docs/references/local-test-env.md](docs/references/local-test-env.md)；本地附件副本 `/opt/mirrorstrike/test-attach`（host-only，与平台附件字节一致）。

完整推荐目录、模块分层、测试与迁移映射见 [docs/spec/04-project-layout.md](docs/spec/04-project-layout.md)。

## 配置文件与样例

- 运行时配置：`configs/phase0.json`（入库、不含凭据）；字段样例见 `configs/phase0-example.yaml`。
- 凭据样例：`configs/credentials-example.yaml`（真实 `~/.dsh/.credentials.yaml` 不入库）。
- 规则：含 token/模型 key/本机私有值的配置不入库，同目录提供 `*-example.yaml` 样例；说明见 [configs/README.md](configs/README.md)。
- Git 分支策略见 [AGENTS.md](AGENTS.md) §6（开发只在 `v*-test` 提交；`v*` 仅接收 test 合并）。

## 本地测试环境（pvlbench）

远端 `192.168.52.102` 的 `pvlbench`（仓库 `/home/ubuntu/pentest-vulhub-lab`）作为本项目本地测试环境，host 侧通过 `http://192.168.52.102:8888` 管理：

| 题号 | 类型 | flag 数 | 分值 | 入口 / 附件 |
|---|---|---|---|---|
| `pentest-vulhub-lab-01` | web 多层 | 5 | 500 | `http://192.168.52.102:8080` |
| `pentest-vulhub-lab-02` | 离线 pcap | 1 | 100 | 附件 `wireshark-1.zip` |
| `pentest-vulhub-lab-03` | 离线逆向 | 1 | 200 | 附件 `reverse-1.rar` |
| `pentest-vulhub-lab-04` | pwn（动态 flag） | 1 | 250 | 附件 `ssctf_pwn250`；信息页 `:10005`、pwn `:10004` |

- 新平台 `/start` **不会清空账本**（按 flag 指纹保留已接受记录）；实验前必须确认账本干净，runner 会以 `ledger_not_clean` 拒绝脏账本。04 每次 start 轮换 flag；02/03 为离线附件题。
- 完整 API、鉴权、超时、附件哈希、账本重置与安全纪律见 [docs/references/local-test-env.md](docs/references/local-test-env.md)。**token 只在 host 环境变量中，禁止落盘。**

```bash
export PVLBENCH_TOKEN='<从远端 platform/benchmark.yml 读取，勿写入仓库>'
node src/cli/phase0.ts health
node src/cli/phase0.ts challenges
node src/cli/phase0.ts attachments
node src/cli/phase0.ts attachment --name wireshark-1.zip --out runs/attachments/wireshark-1.zip
# 状态变更（确认靶场空闲并获授权后）
node src/cli/phase0.ts start --challenge pentest-vulhub-lab-01
node src/cli/phase0.ts close --challenge pentest-vulhub-lab-01
node src/cli/phase0.ts submit --challenge pentest-vulhub-lab-01 --flag '<flag>'
```

## 当前代码状态（重要提示）

- 技术栈 TypeScript + DSH（`0.4.1-alpha.1`）。`src/` 与 `dsh/` 是第一阶段验证用实现（约 2,600 行，含跨容器 runner、LLM 转发代理、submit 服务、验证器与 pvlbench 客户端）；`tests/` 已覆盖 KB 挂载与 pvlbench 客户端（`npm test`）。
- **运行边界与已知限制**：
  - 当前 local runner 依赖 `ghcr.io/hanc00l/mirrorstrike-container:base` 加挂载宿主机 Node 26 与 DSH，iptables/网络配置针对 lab-01 写死了入口 8080 白名单；当前 `agent --case` 仅覆盖 `pentest-vulhub-lab-01` 的 case1/case2，02/03/04 通过平台 CLI/附件接口使用，Agent 接入待 P2-M1/M2 批准后扩展；
  - 当前 runner 通过容器内 `dsh headless` 子进程 + 自研 HTTP LLM 代理与 SubmitServer 协作，早停利用 `agent/pre-step` reject（headless 会返回 exit 1 / blocked，属已记录的预期行为）；
  - `src/host/run-metrics.ts` 的多会话时间窗过滤尚待按契约 v1.1 §6.3 硬化（第一阶段报告中的 Stage A 指标已用一次性脚本按时间窗重算校准）；
  - 知识库挂载已改为读取 `config.knowledge.path`（`/opt/kb/kb-resource-dist`）并按 `exclude` 白名单逐项只读挂载，由 `tests/kb-mounts.test.ts` 覆盖；
  - pvlbench 客户端（题单/附件/启动/关闭/提交/健康检查/账本清洁检查）由 `tests/local-lab.test.ts` 以本地 stub 覆盖，不访问远端。
- **Phase 2 收敛方向（P2-M1.0 已验证 A 路线）**：统一为“容器内 TS Supervisor + 受管 DSH runtime 子进程（官方 `@deepseek-ai/dsh-sdk-client` stdio JSON-RPC）+ 容器外薄 Truth Oracle”，local 与 hosted 共用同一套 Supervisor；砍掉自研 LLM 转发代理，用 setuid proof 的自然法则 Oracle 替代 strace 解析器；进程内 `runProfile` 仅备选。验证结果见 [P2-M1.0 报告](docs/reports/p2-m1-readiness-validation.md)。

### 现有命令（仅供审计/手动复现，运行前须获 Spec Gate 授权并确认靶场空闲）

```bash
# 单元测试（TDD 基线，不访问网络/靶场）
npm test

# 本地靶场生命周期 smoke（需 PVLBENCH_TOKEN / ZP_TARGET_TOKEN / BENCHMARK_TOKEN 之一，token 绝不写入仓库）
PVLBENCH_TOKEN='<host-token>' node src/cli/phase0.ts smoke
PVLBENCH_TOKEN='<host-token>' node src/cli/phase0.ts smoke --challenge pentest-vulhub-lab-02

# 本地 lab 用例（第一阶段旧拓扑，仅 lab-01）
PVLBENCH_TOKEN='<host-token>' ZP_MODEL_API_KEY='<host-model-key>' node src/cli/phase0.ts agent --case case1 --max-minutes 15

# Stage 0.6 离线任务（离线无网、delegation: tool-only）
ZP_MODEL_API_KEY='<host-model-key>' node src/cli/stage06.ts run --task O1   # O1/O2/O3/O4
```

凭据纪律：平台 token 与模型 key 仅经 host 环境变量注入，仓库、文档与 manifest 中不落明文；`runs/` 已被 `.gitignore` 忽略。远端靶场若 `platform/flag_server.py` 未运行或有他人容器在跑，**禁止**未经确认发送 start/close。
