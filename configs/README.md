# configs/ 配置说明

| 文件 | 用途 | 是否入库 |
|---|---|---|
| [targets/local-lab.json](targets/local-lab.json) | 目标/知识库/网络/验收 case（世界配置，pvlbench）；代码经 `src/world/config.ts` 读取 | 是（不含凭据） |
| [runs/local-lab-default.json](runs/local-lab-default.json) | 默认 RunConfig（模型、delegation；可扩展预算/实验参数） | 是（不含凭据） |
| [targets/local-lab-example.yaml](targets/local-lab-example.yaml) | 目标配置的 YAML 样例/字段说明 | 是 |
| [runs/local-lab-default-example.yaml](runs/local-lab-default-example.yaml) | RunConfig 的 YAML 样例/字段说明 | 是 |
| [credentials-example.yaml](credentials-example.yaml) | DSH 模型凭据 `~/.dsh/.credentials.yaml` 的样例 | 是（仅样例） |
| [project-example.yaml](project-example.yaml) | **项目主配置文件入库模板**：当前含 `llm` 段（DeepSeek 条目，`key` 为空） | 是（不含凭据） |
| `configs/project.yaml`（本地文件，不建链接防 fresh clone 死链） | **项目主配置文件本机实例**：用户手工填模型 key 与调 LLM 参数 | **否**（已写入 `.gitignore`；与 `configs/*.local.yaml` 同规则） |

### 项目主配置文件 `project.yaml`（当前支持 `llm` 段）

- **给模型填 key 的位置**：直接编辑本机 `configs/project.yaml` 中 `llm.api_keys` 下 `id: "deepseek"` 条目的 `key: ""`，在双引号内填入你的 sk（例如填入你的 DeepSeek sk 字符串）。该文件已加入 `.gitignore`（`git status`/`git diff` 不会显示它），请**绝不要 `git add -f configs/project.yaml`**。模板与代码说明见 [project-example.yaml](project-example.yaml)。
- **格式参考 mirrorStrike `configs/server.yaml` 的 `api_keys`（LLM）条目**：主字段为 `id`、`key`、`base_url`、`model`、`status`（`active`/`inactive`）、`for`（用途标签数组）；Zero-Prior 扩展可选字段 `provider`（DSH provider id，默认 `deepseek-official`）、`reasoning_effort`（默认 `high`）、`key_env`（key 为空时读取的环境变量名），并兼容别名 `api_key`（`key` 非空时优先）与列表别名 `models`（`api_keys` 优先）。
- **配置文件路径**：默认读取 `<仓库根>/configs/project.yaml`（不存在时回退到环境变量与代码默认，不报错）；用 CLI `--config <路径>` 或环境变量 `ZP_CONFIG_FILE` 指定其它 YAML/JSON 文件时，**文件不存在或格式错误会立即拒绝启动**；YAML/JSON 语法报错不会回显文件内容摘要（防错误消息带出 key 行）。
- **选中哪个条目**：CLI `--model-profile <id>` 或环境变量 `ZP_MODEL_PROFILE` > 配置文件 `llm.default` > 第一个 `status: "active"` 的条目。显式指定不存在的 id 或 `inactive` 条目会拒绝启动；列表非空但全部 `inactive` 也会拒绝启动。
- **优先级（保证与既有 CLI/env 习惯完全兼容）**：
  - 非 key 参数（`provider`/`model`/`reasoning_effort`/`base_url`）：CLI（`--model-id`、`--model-base-url`、`--model-provider`、`--model-reasoning-effort`）> 环境变量（`ZP_MODEL_PROVIDER`/`ZP_MODEL_ID`/`ZP_MODEL_REASONING_EFFORT`/`ZP_MODEL_BASE_URL`）> 配置文件选中条目 > 代码默认值。
  - 模型 key：CLI `--model-key-file` 或 `ZP_MODEL_KEY_FILE` 指定的文件（hosted 含默认烘焙文件与 0400/0600 权限校验）> 环境变量 `ZP_MODEL_API_KEY` > 配置文件条目 `key` > 配置文件条目 `key_env` 指向的环境变量。全部为空时 local 拒绝启动并提示去 `configs/project.yaml` 填 `key` 或 export `ZP_MODEL_API_KEY`。
  - `key` 原值绝不写入 `run-config.json`、`run-manifest.json`、`summary.json` 或日志摘要（已有测试锁定）。

规则：

- 任何含 token、模型 key、flag/口令明文或本机私有值的配置**不得入库**；实际文件写入 `.gitignore`，并在同目录提供 `*-example.yaml` 样例。
- 平台 token（`BENCHMARK_TOKEN` 等）始终只经 host 环境变量（`ZP_TARGET_TOKEN` / `PVLBENCH_TOKEN` / `BENCHMARK_TOKEN`），绝不写入任何配置文件；模型 key 默认走环境变量/凭据文件，按用户 2027-01-01 明确指令也可手工填入已 gitignore 的本地私有配置文件 `configs/project.yaml` 或 `configs/*.local.yaml`（模板与入库文件绝不写真实 key）。
- L3 配置拆分（2026-12-31）：原 `configs/phase0.json` 已拆为 `targets/local-lab.json`（目标/KB/网络/cases）与 `runs/local-lab-default.json`（模型/delegation）；`model` 等运行参数不再写死在代码常量；旧单文件已删除。
- 当前 `targets/local-lab.json` 含 pvlbench 四个 case：`lab-01`（3 flags）、`lab-04`（1 flag）以及 M2a 接入的 `lab-02/03` 离线平台 case（附件/输入路径/briefKind；**尚未跑 Agent 实验**）；`runs/local-lab-default.json` 为本地默认模型/委派配置；P2-M2 真实靶场批次的新 RunConfig 在方案批准后按阶段加入 `runs/`。`--arm A|B|B+` 为 CLI 实验参数（默认 B+），后续可外置到 RunConfig。
- `dsh/*.patch.yml` 是无密钥的 DSH 运行时配置资产，直接入库，无需样例。
- 本地测试环境接口、账本语义与安全纪律见 [../docs/references/local-test-env.md](../docs/references/local-test-env.md)。
