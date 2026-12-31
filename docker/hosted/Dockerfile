# syntax=docker/dockerfile:1
# P2-M4 hosted 打包准备草案（2026-12-31）
# 状态：仅脚手架/文档就绪；**尚未实际构建、未测量 ≤3GiB 压缩上限、未接入 tsec hosted 平台**。
# 构建上下文：.hosted-context/（gitignored；staging 步骤见 docker/hosted/README.md）。
# 注意：credentials.yaml 是含密构建输入（不入 git）；构建产物视为含密制品，按 P2-M4 规则分发。
FROM ghcr.io/hanc00l/mirrorstrike-container:base

# 清除基础镜像自带的旧 /opt/mirrorstrike 资产，保持 hosted 世界干净（不再依赖 empty/ 掩码）。
RUN rm -rf /opt/mirrorstrike

# 运行时：Node 26、受管 DSH runtime、项目依赖、精简 KB、源码与配置。
COPY node26 /opt/node26
COPY dsh-runtime /opt/dsh
COPY node_modules /opt/zero-prior/node_modules
COPY kb/kb-resource-dist /opt/kb/kb-resource-dist
COPY zero-prior/ /opt/zero-prior/

# 模型 key：构建期由受控构建机放置，权限 0600；仅 DSH 原生适配器读取。
COPY --chmod=600 credentials.yaml /root/.dsh/.credentials.yaml

ENV PATH=/opt/node26/bin:${PATH} \
    HOME=/root \
    ZP_RUN_MODE=hosted \
    ZP_DSH_BIN=/opt/dsh/lib/bin.js \
    ZP_DSH_HOME=/root/.dsh-home \
    ZP_WORKSPACE=/workspace \
    DSH_PERMISSION_MODE=danger-full-access \
    ZP_MODEL_PROVIDER=deepseek-official \
    ZP_MODEL_ID=deepseek-flash \
    ZP_MODEL_REASONING_EFFORT=high

WORKDIR /workspace

# 备注（P2-M4 待办）：
# - 模型 baseURL 由 Supervisor 在 ZP_RUN_MODE=hosted 时幂等改写为 http://<host>.tsecbench.gw/<path>；
#   实际 baseURL、fresh DSH_HOME profile 初始化、prompt/task 传入与 hosted submit 通道需按 tsec 平台契约接入；
# - 当前 ENTRYPOINT 仅接受 prompt 作为 argv[2]；hosted 平台如何传入任务/简报尚未对接。
ENTRYPOINT ["/opt/node26/bin/node", "/opt/zero-prior/src/supervisor/entry.ts"]
