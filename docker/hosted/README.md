# Hosted 打包准备（P2-M4 前置，草案）

> 状态（2026-12-31）：**仅打包脚手架与契约说明，尚未实际构建镜像、未验证 ≤3GiB 压缩上限、未接入 tsec hosted 平台**。  
> 目标：为 P2-M4 的 hosted 闭卷出分准备可重复的镜像构建输入、key 权限边界与网关改写；实际构建/平台对接/体积裁剪在 P2-M4 执行。

## 1. 当前已就绪部分

- 网关改写纯函数 [`src/contract/gateway-url.ts`](../../src/contract/gateway-url.ts) + [`tests/unit/gateway-url.test.ts`](../../tests/unit/gateway-url.test.ts)：local 保持原地址；hosted 幂等改写为 `http://<host>.tsecbench.gw/<path>`（官方端点示例：`https://api.deepseek.com/anthropic` → `http://api.deepseek.com.tsecbench.gw/anthropic`）；
- Supervisor [`src/supervisor/entry.ts`](../../src/supervisor/entry.ts)：设置 `ZP_RUN_MODE=hosted` 时，在启动 DSH 前对 `DEEPSEEK_BASE_URL` 执行同一个幂等改写；local 模式行为不变；
- 本地 runner 挂载 `src/contract` 供 Supervisor 导入；不再依赖 `empty/` 掩码（改用 `--tmpfs /opt/mirrorstrike:ro`）；
- 构建配置拆分（`configs/targets/*.json`、`configs/runs/*.json`）为 hosted RunConfig 复用做准备。

## 2. 构建上下文（`.hosted-context/`，gitignored）

```text
.hosted-context/
├── node26/                  # 宿主机 Node 26 运行时（/home/kali/.nvm/versions/node/v26.15.1）
├── dsh-runtime/             # DSH 0.4.1-alpha.1 安装目录（本机 /opt/dsh 实体）
├── node_modules/            # 项目依赖（含 @deepseek-ai/dsh-sdk-client）
├── kb/kb-resource-dist/     # 精简离线 KB（不含 playbook-tsec）
├── zero-prior/              # src/、dsh/、configs/、package.json、tsconfig.json
└── credentials.yaml         # 模型 key（构建期临时放入，0600，不入 git；构建后删除）
```

## 3. 暂存（staging）与构建命令（在仓库根执行；P2-M4 前不实际执行）

```bash
# 1) 准备临时构建上下文（不要提交；含密输入只放临时目录）
mkdir -p .hosted-context/kb .hosted-context/zero-prior
cp -a /home/kali/.nvm/versions/node/v26.15.1 .hosted-context/node26
cp -a "$(readlink -f /opt/dsh)" .hosted-context/dsh-runtime
cp -a node_modules .hosted-context/node_modules
cp -a /opt/kb/kb-resource-dist .hosted-context/kb/kb-resource-dist
rm -rf .hosted-context/kb/kb-resource-dist/playbook-tsec
cp -a src dsh configs package.json tsconfig.json .hosted-context/zero-prior/
install -m 600 /path/to/secure/credentials.yaml .hosted-context/credentials.yaml

# 2) 可选：构建前检查（尚无自动脚本；至少确认无 token/key 明文外泄、无 playbook-tsec）
test ! -e .hosted-context/kb/kb-resource-dist/playbook-tsec

# 3) 构建（需用户批准后执行；P2-M4 实际构建）
docker build -f docker/hosted/Dockerfile -t zp-hosted:prep .hosted-context

# 4) 体积与含密制品检查（P2-M4；目标压缩 ≤3GiB）
docker image inspect zp-hosted:prep --format 'uncompressed={{.Size}}'
docker save zp-hosted:prep | gzip -1 | wc -c

# 5) 清理临时上下文（含 credentials.yaml）
rm -rf .hosted-context
```

## 4. 安全边界（必须遵守）

- **key 零入库**：`credentials.yaml` 只允许出现在 gitignored 的 `.hosted-context/` 或镜像内 `/root/.dsh/.credentials.yaml`（0600）；绝不写入仓库、文档、manifest、日志、提交说明；
- 构建产物视为**含密制品**：镜像 tar/registry 分发按 P2-M4 规则审批；不在公共 registry 推送；
- 不把 `playbook-tsec`、KB 副本或任何 token/flag 明文复制进仓库；`check-secrets` 会扫描仓库文本，`runs/`、`.hosted-context/` 等运行/构建目录 gitignored；
- 不绕过 tsec 闭卷边界：不做 stdout/TLS/日志侧路；hosted 只看最终分。

## 5. P2-M4 待办（当前未做/未验证）

1. 实际构建镜像并实测压缩体积（当前仅脚手架；基础镜像 5.58GB 未压缩，需裁剪/换更小基础镜像）；
2. 接入 tsec hosted 平台入口契约：prompt/task 传入方式、fresh DSH_HOME profile 初始化、submit 通道、平台 token/凭据注入；
3. 确认 hosted 模型 baseURL 与网关后缀配置，并实测 DSH 直连网关（不引入自研代理）；
4. 镜像精简（Kali 工具面、node_modules、DSH、KB 裁剪）与可重复构建脚本；
5. 镜像与 RunConfig 哈希冻结、闭卷出分流程与 exposure/审批记录。
