# configs/ 配置说明

| 文件 | 用途 | 是否入库 |
|---|---|---|
| [phase0.json](phase0.json) | 当前 Phase 0/1 运行配置（pvlbench 目标、KB、网络、case 目标）；代码直接读取 | 是（不含凭据） |
| [phase0-example.yaml](phase0-example.yaml) | 与 phase0.json 对应的 YAML 样例/字段说明 | 是 |
| [credentials-example.yaml](credentials-example.yaml) | DSH 模型凭据 `~/.dsh/.credentials.yaml` 的样例 | 是（仅样例） |

规则：

- 任何含 token、模型 key、flag/口令明文或本机私有值的配置**不得入库**；实际文件写入 `.gitignore`，并在同目录提供 `*-example.yaml` 样例。
- 平台 token 只经 host 环境变量（`ZP_TARGET_TOKEN` / `PVLBENCH_TOKEN` / `BENCHMARK_TOKEN`）；模型 key 可放宿主机 `~/.dsh/.credentials.yaml`（chmod 600）或 `ZP_MODEL_API_KEY`。
- `phase0.json` 当前包含 pvlbench 两个验收 case（`lab-01`=3 flags、`lab-04`=1 flag）与 `model` 直连配置；`phase0-example.yaml` 同步。
- `dsh/*.patch.yml` 是无密钥的 DSH 运行时配置资产，直接入库，无需样例。
- 本地测试环境接口、账本语义与安全纪律见 [../docs/references/local-test-env.md](../docs/references/local-test-env.md)。
