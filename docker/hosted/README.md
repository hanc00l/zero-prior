# Hosted 打包与专用镜像构建说明（已迁移至专用 Dockerfile）

> 状态更新（2026-12-31）：用户明确指定在 `/opt/mirrorstrike-container` 中重新构建 Zero-Prior 专用 tsec hosted 镜像，并**不改动原 mirrorStrike 托管镜像与 Dockerfile**。本仓库此前的 `docker/hosted/Dockerfile` 脚手架已退役（保留该文件仅为历史文档相对链接可达），**正式专用 Dockerfile 与构建脚本在容器仓库新增**。

## 1. 正式专用文件位置（均在 `/opt/mirrorstrike-container` 新增，不修改原文件）

- 专用 Dockerfile：`/opt/mirrorstrike-container/container/Dockerfile.zero-prior-hosted`
  - 以 `kalilinux/kali-rolling` 复刻原 `Dockerfile.tsec-hosted` 的工具层（nmap/sqlmap/nuclei/ffuf/nuclei/chromium/pwntools/jadx/capa 等），但**apt 清单直接不含 `postgresql`、`redis-server`、apt `npm` 和 `tini`**；
  - **不安装** mirrorStrike 的 `pi-coding-agent`，**不复制** `app/`、`bin/`、`kb/`、`deepstrike-kit`（无 `/opt/mirrorstrike` 目录）；
  - 叠加 **Node 26**、**DSH runtime**、**Zero-Prior `src` 与 `dsh` patch**（单 `node_modules` 树共享，零重复拷贝）；
  - 模型 key 用 **BuildKit secret** 写入 `/etc/zero-prior/model-key`（`0400 root`），不进 `ENV`/`ARG`/`history`；
  - `ENTRYPOINT ["/opt/node26/bin/node", "/opt/zero-prior/src/scheduler/cli.ts"]`（PID 1 直接为 Node 调度器本体，保证 `environ-scrub` 清除初始 `/proc/1/environ` 平台 token）。
- 构建与门禁脚本：`/opt/mirrorstrike-container/zero-prior-hosted/build-zero-prior-hosted.sh`
  - 自动在磁盘 `/var/tmp` 组装最小干净构建上下文（不含 `.git`/`runs`/`state`/`tests`/KB/凭据文件）；
  - 自动做 `docker history` / `Config.Env` 无 key 明文检查、容器内 key `0400` 与无 mirrorStrike/PG/Redis 断言；
  - 调用 `export-docker-load-bundle.sh` 导出标准 `docker load` 兼容的 `agent.tar.gz`（单层压平 + `pigz -1`）并执行 **`< 3072 MB`** 压缩门禁（对齐 mirrorStrike 托管 3GB 口径；规避本机 dockerd `docker save` API 卡流）。

## 2. 构建命令（在 `/opt/mirrorstrike-container` 执行；key 走文件不经环境变量明文打印）

```bash
bash zero-prior-hosted/build-zero-prior-hosted.sh \
  --model-key-file /path/to/model.key \
  --tag zero-prior-hosted:latest \
  --output /var/tmp/zero-prior-agent.tar.gz
```

> 警告：构建产物**含模型 key 文件**，属于含密制品，**绝不推公共 registry、绝不入 git**，只通过 tsec 平台要求的私有通道上传。本轮 A 阶段验收使用**合成测试 key** 构建验证，正式送审构建（V4 前置）需换用真实限额模型 key 重新构建并冻结哈希。

## 3. 本仓库侧的能力支撑与本地验收测试

- 网关幂等改写与 fail-closed：[`src/contract/gateway-url.ts`](../../src/contract/gateway-url.ts)（`rewriteGatewayUrl` + `assertHostedGatewayUrl`）与 [`src/supervisor/entry.ts`](../../src/supervisor/entry.ts)；
- hosted 调度入口：[`src/scheduler/cli.ts`](../../src/scheduler/cli.ts)（平台 token 内存持有与 `/proc/self/environ` 初始栈擦除在 [`src/scheduler/environ-scrub.ts`](../../src/scheduler/environ-scrub.ts)）；
- Dockerfile 静态契约单测：[`tests/unit/docker-hosted-config.test.ts`](../../tests/unit/docker-hosted-config.test.ts)（纳入 `npm test`）；
- 真实构建镜像端到端仿真验收：[`tests/integration/a-built-image-hosted-sim.ts`](../../tests/integration/a-built-image-hosted-sim.ts)（零源码挂载、只注入平台两个环境变量，并用模拟网关强制校验模型请求 `x-api-key` 等于烘入的 0400 key）；
- A 阶段验证报告见 [`docs/reports/a-hosted-image-build-results.md`](../../docs/reports/a-hosted-image-build-results.md)。
