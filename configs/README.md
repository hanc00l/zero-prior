# configs/ 配置说明

| 文件 | 用途 | 是否入库 |
|---|---|---|
| [targets/local-lab.json](targets/local-lab.json) | 目标/知识库/网络/验收 case（世界配置，pvlbench）；代码经 `src/world/config.ts` 读取 | 是（不含凭据） |
| [runs/local-lab-default.json](runs/local-lab-default.json) | 默认 RunConfig（模型、delegation；可扩展预算/实验参数） | 是（不含凭据） |
| [targets/local-lab-example.yaml](targets/local-lab-example.yaml) | 目标配置的 YAML 样例/字段说明 | 是 |
| [runs/local-lab-default-example.yaml](runs/local-lab-default-example.yaml) | RunConfig 的 YAML 样例/字段说明 | 是 |
| [credentials-example.yaml](credentials-example.yaml) | DSH 模型凭据 `~/.dsh/.credentials.yaml` 的样例 | 是（仅样例） |

规则：

- 任何含 token、模型 key、flag/口令明文或本机私有值的配置**不得入库**；实际文件写入 `.gitignore`，并在同目录提供 `*-example.yaml` 样例。
- 平台 token 只经 host 环境变量（`ZP_TARGET_TOKEN` / `PVLBENCH_TOKEN` / `BENCHMARK_TOKEN`）；模型 key 可放宿主机 `~/.dsh/.credentials.yaml`（chmod 600）或 `ZP_MODEL_API_KEY`。
- L3 配置拆分（2026-12-31）：原 `configs/phase0.json` 已拆为 `targets/local-lab.json`（目标/KB/网络/cases）与 `runs/local-lab-default.json`（模型/delegation）；`model` 等运行参数不再写死在代码常量；旧单文件已删除。
- 当前 `targets/local-lab.json` 含 pvlbench 四个 case：`lab-01`（3 flags）、`lab-04`（1 flag）以及 M2a 接入的 `lab-02/03` 离线平台 case（附件/输入路径/briefKind；**尚未跑 Agent 实验**）；`runs/local-lab-default.json` 为本地默认模型/委派配置；P2-M2 真实靶场批次的新 RunConfig 在方案批准后按阶段加入 `runs/`。`--arm A|B|B+` 为 CLI 实验参数（默认 B+），后续可外置到 RunConfig。
- `dsh/*.patch.yml` 是无密钥的 DSH 运行时配置资产，直接入库，无需样例。
- 本地测试环境接口、账本语义与安全纪律见 [../docs/references/local-test-env.md](../docs/references/local-test-env.md)。
