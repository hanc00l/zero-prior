# A 切片：Zero-Prior tsec hosted 专用 all-in-one 镜像构建与本地验收报告

> 日期：2026-12-31  
> 授权依据：用户先批准“批准A，先做A”，随后明确指示：“hosted的all-in-one镜像是用于上传到tsec的镜像，需要在/opt/mirrorstrike-container中重新构建一个用于zero-prior的专用镜像，在原tsec托管镜像基础上，移除mirrorstrike依赖的pg/redis等，同时添加本项目使用的相关依赖。请按这个思路构建，原有的mirrorstrike的托管镜像和docker文件请不要动。”  
> 边界：**只做了本地镜像构建、导出与本地仿真平台端到端验证**。全程使用**合成测试模型 key**（`0600` 临时文件，非真实模型 key）烘焙进镜像；**未连接真实 tsec 平台、未发送任何真实 start/close/submit、未消耗真实模型 token、未修改任何原 mirrorStrike Dockerfile 或镜像**。

## 1. 最重要的结论（先看这里）

- **专用镜像已构建成功并通过本地端到端仿真**：镜像 tag `zero-prior-hosted:a1`（构建出的镜像 ID `sha256:2aae40780ddc1d5905ab65149a672d5c0911fab32c6c829601259c0ffb94d236`），Docker 报告未压缩大小 **6.05 GB**；在**零源码/Node/DSH 挂载、只注入平台两个环境变量**下跑本地仿真平台闭环，输出标记 **`BUILT_IMAGE_HOSTED_SIM_OK`**（退出码 0）。
- **压缩交付包体积门禁通过**：生成 `/var/tmp/zero-prior-a1-agent.tar.gz`，大小 **2,388,054,949 字节**（`du -m` **2278 MB**，约 **2.224 GiB**）——**同时低于** `3000 MB`（十进制 3 GB）、`3072 MB`（mirrorStrike 官方 `du -m < 3072` 门禁）与 `3221 MB`（3 GiB）三重上限，余量约 **790 MB**。
- **原文件与原镜像零改动（有 git 证据）**：在 `/opt/mirrorstrike-container` 执行 `git status --short`，仅有 2 个未跟踪新增路径：
  - `container/Dockerfile.zero-prior-hosted`
  - `zero-prior-hosted/`（内含 `build-zero-prior-hosted.sh`、`export-docker-load-bundle.sh`、`README.md`）  
  原有 `container/Dockerfile.tsec-hosted`、`Dockerfile`、`Dockerfile.base` 与 `mirrorstrike-agent:latest` / `ghcr.io/hanc00l/mirrorstrike-container:base` 镜像**均未修改、未覆盖、未删除**。
- **重要提醒（送审前必做）**：当前本地镜像 `zero-prior-hosted:a1` 与 `/var/tmp/zero-prior-a1-agent.tar.gz` 内烘的是**合成测试假 key，绝不可直接上传 tsec 托管评测**！正式送审（V4 前置）时须用真实限额模型 key 文件重新执行构建脚本并冻结镜像与 RunConfig 哈希。

---

## 2. 专用镜像定义（与原 tsec 托管镜像的关系及取舍）

### 2.1 保留与移除（对照原 `Dockerfile.tsec-hosted`）

| 维度 | 原 tsec 托管镜像（`mirrorstrike-agent`） | Zero-Prior 专用镜像（`Dockerfile.zero-prior-hosted`） |
|---|---|---|
| 基础与工具栈 | `kalilinux/kali-rolling` + Kali 渗透工具清单 + nmap 托管入口修复 | **完全相同**（保留原 apt 渗透/CTF/Pwn 工具清单、nmap setcap 与 wrapper 修复、exploitdb、kubectl、pwntools/z3、chromium 浏览器层、JDK8、Android jadx/apktool/裁剪 JRE、capa、`one_gadget`/`seccomp-tools`） |
| 服务端依赖 | 内置 `postgresql` 与 `redis-server` | **原生不安装**（apt 清单直接删除，镜像层与容器文件系统内无 `/usr/lib/postgresql`、`/usr/bin/redis-server` 与数据目录，Dockerfile 带 `test ! -e` 硬断言） |
| `tini` 与 apt `npm` | 安装 `tini`、Kali apt `npm` | **不安装**（避免双 node 冲突与 PID 1 干扰） |
| AI 执行器 | `@earendil-works/pi-coding-agent` | **不安装**（Zero-Prior 使用 DSH runtime） |
| mirrorStrike 物料层 | `COPY runtime-tools/deepstrike-kit`、`COPY kb/`、`COPY app/`、`COPY bin/`（合计约 600 MB 独立层） | **完全不复制**（镜像内 `/opt/mirrorstrike` 目录不存在，不带 mirrorStrike KB 语料与 kit，符合零 KB 原生基线） |
| 环境变量 | `MS_RUN_MODE=hosted` 等 | **不含任何 `MS_*` 变量**；仅设非密运行参数（`ZP_RUN_MODE=hosted`、`ZP_DSH_BIN=/opt/dsh/lib/bin.js`、`ZP_NODE_BIN=/opt/node26/bin/node` 等） |
| 新增运行时 | 无 DSH | **Node 26 单二进制**（`/opt/node26/bin/node`，含原生 `zstdDecompressSync`）、**DSH runtime**（`/opt/dsh`）、**`dsh-sdk-client`**（并入 DSH 同一 `node_modules` 树，避免 800MB 级重复）、**Zero-Prior `src/` 与 `dsh/*.yml`** |
| 模型 key | mirrorStrike `config.yaml` | **BuildKit secret** 写入 `/etc/zero-prior/model-key`（`0400 root`），**不进 `ENV`/`ARG`/`history` 明文**，不触发 BuildKit `SecretsUsedInArgOrEnv` 告警（代码内 `resolveModelKeyFile` 默认回退该路径） |
| ENTRYPOINT | `tini -- entrypoint.sh`（mirrorStrike guard 调度） | **`["/opt/node26/bin/node", "/opt/zero-prior/src/scheduler/cli.ts"]`**（PID 1 直接为 Node 调度器本体，使 `environ-scrub` 能擦除 `/proc/1/environ` 初始秘密） |

### 2.2 为什么 pinned 工具改用多阶段 `COPY --from` 离线提取

- 首次构建实测：本机访问 `kali.download` 与 PyPI 正常（apt 888 包高速下载并已成功缓存），但 **GitHub release 二进制下载持续 `Connection reset by peer`**（即使 `curl` 加 5 次重试也失败），SDKMAN 等外部下载链路同样不可靠；
- 因此专用 Dockerfile 在工具层之后，**通过多阶段 `FROM ${MS_SRC_IMAGE} AS ms_src`（默认 `mirrorstrike-agent:latest`，只读源 stage）用 `COPY --from=ms_src` 直接复制原 tsec 托管镜像里已安装好的工具产物**（chisel、grpcurl、httpx、jwt_tool、JDK8、jadx/apktool/JRE、capa、playwright npm 包与配置、one_gadget/seccomp-tools gem），版本与原 tsec 托管镜像**字节级一致且零 GitHub 下载**；
- 注：从原镜像复制的 `jwt_tool.py` 原镜像中已被打过非交互补丁，故删去了重复打补丁的断言步骤，只保留原冒烟验证（实测通过）。

---

## 3. 验证结果（全部实测输出）

### 3.1 构建与镜像安全自检

`build-zero-prior-hosted.sh` 一次跑通全部 51 个 stage 构建步骤：
- 构建期硬断言全部通过：Node 主版本 ≥26 且 `zstdDecompressSync` 存在（打印 `node OK v26.15.1`）；在 `/opt/zero-prior` 下 ESM 命名导入 `DeepSeekHarness`（`@deepseek-ai/dsh-sdk-client`）和 `defineTool`（`@deepseek-ai/dsh-tools`）成功（打印 `dsh sdk imports OK`）；`/etc/zero-prior/model-key` 权限 `0400`；`/opt/mirrorstrike`、`/usr/lib/postgresql`、`/var/lib/postgresql`、`/usr/bin/redis-server` 均不存在；
- 构建脚本三项自检输出：
  - `[selfcheck] docker history 无 key 明文通过`
  - `[selfcheck] image inspect Config.Env 无 key 明文通过`
  - `[selfcheck] 容器内 key 0400 与无 mirrorStrike/PG/Redis 断言通过`

### 3.2 构建产物的零挂载端到端 hosted 仿真（核心验收）

测试脚本：[tests/integration/a-built-image-hosted-sim.ts](../../tests/integration/a-built-image-hosted-sim.ts)（运行命令：
`node tests/integration/a-built-image-hosted-sim.ts --image zero-prior-hosted:a1 --expect-key-file <构建用key文件>`）。

- **隔离真实性**：`docker run` **不挂载任何源码、Node、DSH、`node_modules` 或 key 文件目录**（只用镜像内置文件），只传平台标准注入的 `-e BENCHMARK_TOKEN=...` 和 `-e BENCHMARK_BASE_URL=...`，以 `ENTRYPOINT + CMD` 方式启动；
- **key 真实可用性证明**：搭建独立模拟网关容器（`api.deepseek.com.tsecbench.gw:80`），**网关强制校验每个模型请求的 `x-api-key` 头必须等于构建时烘入的 0400 文件中的 key 值，否则直接回 401**——最终两题全部解出，证明镜像内的 key 文件被 DSH 原生模型适配器真实读取并正确使用；
- **负面对照 A**：不传 `BENCHMARK_TOKEN` 启动镜像 → 非零退出 fail-closed，仿真平台收到的 HTTP 请求数为 **0**；
- **正面对照结果**：退出码 `0`，`fullySolvedThisRunCount = 2`（在线 2-flag 题与离线附件题平台 `isCompleted` 全为 true），`gainedFlagsTotal = 3`，`promptPurityViolations = 0`，`leakedEnvCount = 0`，早停后模型额外请求 `extraModelCallsAfterDone = 0`，Agent 在 `env` 与 `/proc/1/environ` 中均未发现平台 token；运行结束后零容器残留，验收标记 **`BUILT_IMAGE_HOSTED_SIM_OK`**。

### 3.3 压缩交付包导出、体积门禁与格式核验（如实披露本机 dockerd 限制）

- **交付物路径与体积**：`/var/tmp/zero-prior-a1-agent.tar.gz`——`2,388,054,949` 字节，`du -m` = **2278 MB**（2.224 GiB），**通过 `< 3072 MB` 门禁**；内层单层 `layer.tar` 的 `diff_id` = `734976f7d31b52a9de084d8b020da30d3b42e1adaebce0910d92eaaa20dba56c`；
- **为什么没用 `docker save` 导出（如实说明）**：实测本机 dockerd 的经典镜像导入/导出 API（`docker save`、`docker load`、`docker import`）在处理层时卡在 daemon 内部的 `chrootarchive`/`tarexport` 层处理（goroutine 栈显示阻塞在 `chrootarchive.doUnpack` / `CopyCtx`，客户端收不到流），多次等待超过 5 分钟无进展。而直接用 `MergedDir` 流式经 `pigz` 压缩只需 1m52s；
- **采用的导出方式**：`export-docker-load-bundle.sh` 直接从运行态容器的 `MergedDir` 联合视图用 `tar --numeric-owner` 顺序写出单层 `layer.tar`，按 **Docker Save v1 标准格式**封装（`manifest.json` + `<configId>.json` + `repositories` + `<diffId>/layer.tar`，含正确 `rootfs.diff_ids` 哈希）后用 `pigz -1` 压缩。该格式与 `docker save` 同为标准 `docker-archive` 格式，可直接用于平台镜像加载；
- **已完成的格式核验证据（诚实说明未完成的项）**：
  1. **Docker daemon 已实际解析接受**：`docker load -i` 成功读取完整 2.388 GB 压缩包并解析通过 `manifest.json` 与 config JSON、进入最后的 `overlay2.ApplyDiff`（`chrootarchive.doUnpack`）层解包阶段后才卡在本机 daemon 层解包上——若元数据或 manifest/diff_id 格式不合法，`docker load` 在解析阶段就会报错，不会进入 `ApplyDiff`（受本机 daemon 层解包限制，**`docker load` 回读最终落盘在超时前未完成，在此如实注明**）；
  2. **独立纯用户态流式核验通过**：脚本流式读取 `agent.tar.gz`，验证外层 `manifest.json`/`repositories`/`<config>.json` 可正常 JSON 解析，`Layers[0]` 指向的内层 `layer.tar`（5,987,543,040 字节）完整可读且其 **SHA256 与 config `rootfs.diff_ids` 完全一致**；内层含全部 4 个核心运行文件（`/opt/node26/bin/node`、`/opt/dsh/lib/bin.js`、`/opt/zero-prior/src/scheduler/cli.ts`、`/etc/zero-prior/model-key`），`model-key` 权限确为 `0400`，禁用目录（`opt/mirrorstrike`、`usr/lib/postgresql`、`usr/bin/redis-server`）匹配数为 **0**（标记 `BUNDLE_ARCHIVE_VERIFIED_OK`）。
  3. **镜像自身可运行性已由 3.2 直接证明**：被导出成该包的源镜像 `zero-prior-hosted:a1` 已在 Docker 中直接运行并通过端到端仿真。
  - 建议 V4 送审上传前，在上传通道/仓库侧用平台对应的加载器（如 Buildah/Skopeo 或平台接口）做一次正式导入确认（避开本机 dockerd `chrootarchive` 限制即可）。

### 3.4 仓库内自动测试与质量门

- 新增静态契约单测 [tests/unit/docker-hosted-config.test.ts](../../tests/unit/docker-hosted-config.test.ts)（纳入 `npm test`）：校验 Dockerfile 不含 `postgresql`/`redis-server` 安装、不含 `pi-coding-agent`/`deepstrike-kit`/`MS_RUN_MODE`、key 走 BuildKit secret 且无 KEY 类路径 ENV、ENTRYPOINT 直驱 node 且无 `tini`；并测试 `resolveModelKeyFile` 优先级纯函数；
- `npm test`、typecheck、`npm run check`（含链接与密钥扫描）与 `oracle:gate` 全绿（见提交记录）。

---

## 4. 未做事项与后续（V3 / V4 前待批准）

1. **未做真实 tsec V3 开卷 smoke**：未连真实 tsec 平台、未连 OpenVPN、未消耗真实模型 token；
2. **未生成含真实 key 的送审包**：当前本地镜像和压缩包烘的是合成测试 key，正式 V4 前需用户提供/指定限额模型 key 文件并重新构建（工具层已全部命中 BuildKit 缓存，换 key/代码重建时工具层秒过，只需重跑末尾几层与导出）；
3. **V3 前仍需用户确认**：tsec local 的 OpenVPN 配置文件路径、平台 token（建议轮换后仅经 host 环境变量注入）、smoke 题号切片/槽位与单题时间预算，以及平台当前无外部占用的确认；
4. **外部容器仓库的新增文件未替用户 git commit**：按只新增约定，`/opt/mirrorstrike-container` 下新文件留在工作区（`git status` 显示为未跟踪新增），由用户决定是否在外部仓库提交；Zero-Prior 仓库本轮改动提交到本地 `v0.1.0-test`（不 push、不合并发布分支）。
