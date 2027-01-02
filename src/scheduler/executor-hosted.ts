// hosted 执行后端：在当前容器内直接 spawn 本题 Supervisor（entry.ts）子进程，不套内层 Docker。
// 安全核心：env 采用显式白名单构造（绝不展开 process.env），BENCHMARK_TOKEN/BENCHMARK_BASE_URL 绝不进入子进程。

import { existsSync } from 'node:fs';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { runSpawnCapture } from './exec-utils.ts';
import type { ExecutorFn, ExecutorInput } from './types.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

export function buildHostedChildEnv(input: ExecutorInput): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of ['PATH', 'HOME', 'LANG', 'LC_ALL', 'TZ', 'TMPDIR', 'SSL_CERT_FILE', 'NODE_EXTRA_CA_CERTS']) {
    const val = process.env[key];
    if (typeof val === 'string' && val.length > 0) env[key] = val;
  }
  env.PATH = path.dirname(process.env.ZP_NODE_BIN ?? process.execPath) + ':/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
  // 模型/工具子进程需要可达的 JAVA_HOME：优先沿用镜像内已经校验过的 ENV，其次兜底到可读 JDK 路径。
  const javaHome = process.env.JAVA_HOME;
  if (javaHome) env.JAVA_HOME = javaHome;
  else if (existsSync('/opt/tools/jdk8')) env.JAVA_HOME = '/opt/tools/jdk8';
  env.DSH_HOME = input.dshHome;
  env.ZP_DSH_HOME = input.dshHome;
  env.ZP_WORKSPACE = input.workspaceDir;
  env.ZP_DSH_BIN = input.dshBin ?? process.env.ZP_DSH_BIN ?? '/opt/dsh/lib/bin.js';
  env.ZP_DSH_PROFILE = 'zero';
  env.DEEPSEEK_BASE_URL = input.modelBaseUrl;
  env.DEEPSEEK_API_KEY = input.modelApiKey;
  env.ZP_SUBMIT_URL = input.submitUrl;
  env.ZP_SUBMIT_TOKEN = input.submitToken;
  env.ZP_RUN_MODE = input.runMode;
  env.ZP_MODEL_PROVIDER = input.modelProvider;
  env.ZP_MODEL_ID = input.modelId;
  env.ZP_MODEL_REASONING_EFFORT = input.modelReasoning;
  env.ZP_DELEGATION = 'off';
  env.ZP_SUBMIT_HTTP_TIMEOUT_MS = '35000';
  env.DSH_PERMISSION_MODE = 'danger-full-access';
  if (input.capabilities.fsPrimitives) env.ZP_FS_PRIMITIVES = 'on';
  if (input.capabilities.recall) env.ZP_RECALL = 'on';
  if (input.persistDir) env.ZP_PERSIST_DIR = input.persistDir;
  return env;
}

function parseFinishReason(tailOut: string): string | undefined {
  for (const line of tailOut.split('\n').reverse()) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line) as { type?: string; finishReason?: string };
      if (obj.type === 'final') return obj.finishReason;
    } catch { /* 忽略非 JSON 尾行 */ }
  }
  return undefined;
}

export const runHostedExecutor: ExecutorFn = async (input: ExecutorInput) => {
  await mkdir(input.taskRunDir, { recursive: true });
  const env = buildHostedChildEnv(input);
  const entryPath = path.join(ROOT, 'src/supervisor/entry.ts');
  const res = await runSpawnCapture({
    command: process.env.ZP_NODE_BIN ?? process.execPath,
    args: [entryPath, input.brief],
    cwd: input.workspaceDir,
    env,
    maxMs: input.maxMs,
    stdoutFile: path.join(input.taskRunDir, 'dsh.stdout.jsonl'),
    stderrFile: path.join(input.taskRunDir, 'dsh.stderr.log'),
    detached: true,
    signal: input.signal,
  });
  const finishReason = parseFinishReason(res.tailOut);
  if (finishReason) await writeFile(path.join(input.taskRunDir, 'finish-reason.txt'), finishReason + '\n');
  return {
    exitCode: res.exitCode,
    timedOut: res.timedOut,
    error: res.error,
    durationMs: res.durationMs,
  };
};

