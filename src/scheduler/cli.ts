// tsec 最小系统入口：local（宿主机起 Docker 子容器）与 hosted（镜像 ENTRYPOINT 直驱）共用。
// 平台凭据只在内存持有；hosted 模式下读入后立即从 process.env 删除，防止任何子进程继承。

import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LocalLabTarget } from '../targets/local-lab.ts';
import { rewriteGatewayUrl, assertHostedGatewayUrl } from '../contract/gateway-url.ts';
import { resolvePolicyFromEnv } from './policy.ts';
import { schedulerExitCode, resolveBoolFlag } from './core.ts';
import { parseKnowledgeOptions, resolveLocalKnowledge, resolveHostedKnowledge } from './knowledge.ts';
import { runTsecBenchmark } from './runner.ts';
import { runLocalExecutor } from './executor-local.ts';
import { runHostedExecutor } from './executor-hosted.ts';
import { scrubProcessEnvironSecrets } from './environ-scrub.ts';
import { loadProjectConfigFile, resolveLlmSettings } from './project-config.ts';
import type { SchedulerDeps, TsecRunConfig } from './types.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

function argValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
}

function numArg(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error('invalid numeric CLI value: ' + raw);
  return n;
}

function numArgNonNegative(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new Error('invalid non-negative CLI value: ' + raw);
  return n;
}

export function makeLocalLabClientFactory(baseUrl: string, token: string) {
  return (uniqueCode: string) => new LocalLabTarget(
    { baseUrl, entryUrl: '', uniqueCode, expectedFlagCount: 1 },
    token,
    { timeouts: { submitMs: 10_000, startMs: 360_000, closeMs: 45_000, listMs: 20_000, downloadMs: 120_000, probeMs: 5_000 } },
  );
}

export const DEFAULT_HOSTED_MODEL_KEY_FILE = '/etc/zero-prior/model-key';

/** 纯函数：模型 key 文件解析优先级 --model-key-file > ZP_MODEL_KEY_FILE > hosted 默认烘焙路径（存在时）。 */
export function resolveModelKeyFile(
  cliFile: string | undefined,
  envFile: string | undefined,
  hosted: boolean,
  defaultFile = DEFAULT_HOSTED_MODEL_KEY_FILE,
): string | undefined {
  if (cliFile) return cliFile;
  if (envFile) return envFile;
  if (hosted && existsSync(defaultFile)) return defaultFile;
  return undefined;
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  const modeRaw = argValue(argv, '--mode') ?? (process.env.ZP_RUN_MODE === 'hosted' ? 'hosted' : 'local');
  if (modeRaw !== 'local' && modeRaw !== 'hosted') throw new Error('invalid --mode: ' + modeRaw);
  const mode: 'local' | 'hosted' = modeRaw;

  // 先读入内存变量，随后同时从 process.env 和 /proc/self/environ 的初始栈内存中抹除（防 Agent 读 /proc/1/environ）。
  const platformBaseUrl = process.env.BENCHMARK_BASE_URL ?? '';
  const platformToken = process.env.BENCHMARK_TOKEN || process.env.ZP_TARGET_TOKEN || '';
  if (mode === 'hosted') {
    const scrubbed = scrubProcessEnvironSecrets([
      { key: 'BENCHMARK_TOKEN', value: platformToken },
      { key: 'BENCHMARK_BASE_URL', value: platformBaseUrl },
      { key: 'ZP_TARGET_TOKEN', value: process.env.ZP_TARGET_TOKEN ?? '' },
    ]);
    if (scrubbed.residualKeys.length > 0) {
      throw new Error('hosted credential fail-closed: platform credentials still visible in /proc/self/environ: ' + scrubbed.residualKeys.join(','));
    }
  } else {
    delete process.env.BENCHMARK_TOKEN;
    delete process.env.BENCHMARK_BASE_URL;
  }
  if (!platformBaseUrl || !platformToken) throw new Error('BENCHMARK_BASE_URL and BENCHMARK_TOKEN are required');

  // 项目配置文件（默认 <仓库根>/configs/project.yaml；--config 或 ZP_CONFIG_FILE 显式指定时缺失即报错）。
  const explicitConfigPath = argValue(argv, '--config') ?? process.env.ZP_CONFIG_FILE;
  const projectConfigPath = explicitConfigPath ? path.resolve(explicitConfigPath) : path.join(ROOT, 'configs', 'project.yaml');
  const { projectConfig } = await loadProjectConfigFile(projectConfigPath, Boolean(explicitConfigPath));

  // 模型 key 文件优先级最高（CLI --model-key-file / env ZP_MODEL_KEY_FILE / hosted 默认烘焙文件）。
  const keyFile = resolveModelKeyFile(argValue(argv, '--model-key-file'), process.env.ZP_MODEL_KEY_FILE, mode === 'hosted');
  let keyFileContents: string | undefined;
  if (keyFile) {
    const st = await stat(keyFile);
    if (mode === 'hosted' && (st.mode & 0o077) !== 0) {
      throw new Error('model key file permissions must be 0400 or 0600 (no group/other access): ' + keyFile);
    }
    keyFileContents = (await readFile(keyFile, 'utf8')).trim();
  }

  // 非 key 字段 CLI > env > 项目配置 llm 条目 > 默认；key 为 keyFile > ZP_MODEL_API_KEY > config.key > config.key_env。
  const llm = resolveLlmSettings({
    projectConfig,
    cli: {
      ...(argValue(argv, '--model-profile') ? { modelProfile: argValue(argv, '--model-profile') } : {}),
      ...(argValue(argv, '--model-id') ? { modelId: argValue(argv, '--model-id') } : {}),
      ...(argValue(argv, '--model-base-url') ? { modelBaseUrl: argValue(argv, '--model-base-url') } : {}),
      ...(argValue(argv, '--model-provider') ? { modelProvider: argValue(argv, '--model-provider') } : {}),
      ...(argValue(argv, '--model-reasoning-effort') ? { modelReasoningEffort: argValue(argv, '--model-reasoning-effort') } : {}),
    },
    env: process.env,
    ...(keyFileContents !== undefined ? { keyFileContents } : {}),
  });
  const modelApiKey = llm.modelApiKey;
  if (!modelApiKey) {
    throw new Error(mode === 'hosted'
      ? 'hosted model key file required (--model-key-file)'
      : 'model API key required: fill key in ' + projectConfigPath + ' (llm entry) or export ZP_MODEL_API_KEY (or pass --model-key-file)');
  }

  const modelBaseUrl = llm.baseUrl;
  if (mode === 'hosted') {
    // 网关 fail-closed 预检：非 http://*.tsecbench.gw/... 直接拒绝启动。
    assertHostedGatewayUrl(rewriteGatewayUrl(modelBaseUrl, 'hosted'));
  }

  const runId = (process.env.TSEC_RUN_NAME ?? 'tsec-' + mode + '-' + Date.now()).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 64);
  const defaultRunRoot = mode === 'hosted' ? path.join('/tmp', 'zp-tsec-runs', runId) : path.join(ROOT, 'runs', 'tsec-' + runId);
  const runRootDir = argValue(argv, '--run-dir') ?? defaultRunRoot;

  const policy = resolvePolicyFromEnv(process.env);
  const localImage = argValue(argv, '--local-image') ?? process.env.ZP_LOCAL_IMAGE;
  const kbOptions = parseKnowledgeOptions(argv, process.env);
  const knowledge = mode === 'hosted' ? resolveHostedKnowledge(kbOptions) : resolveLocalKnowledge(kbOptions);
  const config: TsecRunConfig = {
    runId, runMode: mode,
    slots: Math.round(numArg(argValue(argv, '--slots'), policy.slots)),
    perTaskMinutes: numArg(argValue(argv, '--per-task-minutes'), policy.perTaskMinutes),
    multiFlagBudgetMultiplier: numArg(argValue(argv, '--multi-flag-multiplier'), policy.multiFlagBudgetMultiplier),
    maxAttempts: Math.round(numArg(argValue(argv, '--max-attempts'), policy.maxAttempts)),
    windowMinutes: numArg(argValue(argv, '--window-minutes'), policy.windowMinutes),
    closeReserveMinutes: numArgNonNegative(argValue(argv, '--close-reserve-minutes'), policy.closeReserveMinutes),
    prepareReserveMinutes: numArgNonNegative(argValue(argv, '--prepare-reserve-minutes'), policy.prepareReserveMinutes),
    readyTimeoutSec: Math.round(numArg(argValue(argv, '--ready-timeout-sec'), policy.readyTimeoutSec)),
    only: argValue(argv, '--only') !== undefined ? argValue(argv, '--only')!.split(',').map((s) => s.trim()).filter(Boolean) : policy.only,
    exclude: argValue(argv, '--exclude') !== undefined ? argValue(argv, '--exclude')!.split(',').map((s) => s.trim()).filter(Boolean) : policy.exclude,
    rejectDedupe: !argv.includes('--no-reject-dedupe'),
    submitRetryBudgetMs: 24_000,
    capabilities: { fsPrimitives: !argv.includes('--no-fs-primitives'), recall: !argv.includes('--no-recall') },
    timeFacts: resolveBoolFlag(argv, '--time-facts', '--no-time-facts', process.env.BENCHMARK_TIME_FACTS),
    retryMemory: resolveBoolFlag(argv, '--retry-memory', '--no-retry-memory', process.env.BENCHMARK_RETRY_MEMORY),
    model: {
      provider: llm.provider,
      model: llm.model,
      reasoningEffort: llm.reasoningEffort,
      baseUrl: modelBaseUrl,
    },
    modelApiKey, platformBaseUrl, platformToken, runRootDir,
    ...(localImage ? { localImage } : {}),
    ...(knowledge ? { knowledge } : {}),
  };

  const factory = makeLocalLabClientFactory(platformBaseUrl, platformToken);
  const deps: SchedulerDeps = {
    createPlatformClient: factory,
    listClient: factory(''),
    executor: mode === 'hosted' ? runHostedExecutor : runLocalExecutor,
  };
  const summary = await runTsecBenchmark(config, deps);
  const exitCode = schedulerExitCode(summary.stoppedReason);
  process.stdout.write(JSON.stringify({
    ok: exitCode === 0,
    runId: summary.runId, runMode: summary.runMode, stoppedReason: summary.stoppedReason,
    totals: summary.totals, summaryPath: path.join(runRootDir, 'summary.json'),
  }) + '\n');
  return exitCode;
}

const isDirect = process.argv[1] ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) : false;
if (isDirect) {
  main().then((code) => process.exit(code)).catch((err: unknown) => {
    const msg = err instanceof Error ? (err.stack ?? err.message) : String(err);
    // stderr 脱敏：不回显任何疑似 Bearer 值。
    process.stderr.write(msg.replace(/Bearer\s+\S+/g, 'Bearer <REDACTED>') + '\n');
    process.exit(1);
  });
}

