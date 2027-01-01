import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DeepSeekHarness, type DeepSeekHarnessOptions } from '@deepseek-ai/dsh-sdk-client';
import { rewriteGatewayUrl, assertHostedGatewayUrl } from '../contract/gateway-url.ts';

// P2-M1 容器内 Supervisor 入口：经官方 SDK（stdio JSON-RPC）启动并驱动受管的 DSH runtime 子进程。
// 不再使用自研 LLM 转发代理；模型由 DSH 原生适配器直连容器网络允许的模型端点。
// 早停仍由 DSH 内 submit 插件（agent/pre-step reject）触发；本进程只负责启动、等待与回收。
// 运行环境（由 host runner 注入）：DSH_HOME、DEEPSEEK_BASE_URL、DEEPSEEK_API_KEY、
// ZP_SUBMIT_URL、ZP_SUBMIT_TOKEN、ZP_DELEGATION、ZP_MODEL_PROVIDER、ZP_MODEL_ID、ZP_MODEL_REASONING_EFFORT；
// hosted 打包另设 ZP_RUN_MODE=hosted（启动 DSH 前用纯函数幂等改写模型 baseURL 到 tsec 网关）。

const PROMPT = process.argv[2] ?? '';
const RUN_MODE = process.env.ZP_RUN_MODE === 'hosted' ? 'hosted' : 'local';
const DSH_HOME = process.env.ZP_DSH_HOME ?? '/opt/zero-prior/dsh-home';
const WORKSPACE = process.env.ZP_WORKSPACE ?? '/workspace';
const DSH_BIN = process.env.ZP_DSH_BIN ?? '/opt/dsh/lib/bin.js';
const PROFILE = process.env.ZP_DSH_PROFILE ?? 'zero';
const DELEGATION = process.env.ZP_DELEGATION ?? 'off';
const PROVIDER = process.env.ZP_MODEL_PROVIDER ?? 'deepseek-official';
const MODEL = process.env.ZP_MODEL_ID ?? 'deepseek-flash';
const REASONING = process.env.ZP_MODEL_REASONING_EFFORT ?? '';

function patchPaths(): string[] {
  const patches = ['/opt/zero-prior/dsh/zero-prior.patch.yml'];
  if (DELEGATION === 'tool-only') patches.push('/opt/zero-prior/dsh/subagent-tool-only.patch.yml');
  // 感官/运动原语开关（默认关闭保持基线）：开放原生 read/write/edit，关闭 applyPatch 工作流包装。
  if (process.env.ZP_FS_PRIMITIVES === 'on') {
    const patchFile = path.join(DSH_HOME, 'zp-fs-primitives.patch.yml');
    writeFileSync(patchFile, [
      '- id: tool-fs',
      '  config:',
      '    read: true',
      '    write: true',
      '    edit: true',
      '    applyPatch: false',
      '',
    ].join('\n'));
    patches.push(patchFile);
  }
  return patches;
}

async function main(): Promise<void> {
  if (!PROMPT.trim()) throw new Error('missing prompt: pass brief as argv[2]');
  // hosted：在启动 DSH 前将模型 baseURL 幂等改写为网关地址；local 保持原地址（仅规范化尾部斜杠）。
  const rawBaseUrl = process.env.DEEPSEEK_BASE_URL;
  if (rawBaseUrl) {
    const rewritten = rewriteGatewayUrl(rawBaseUrl, RUN_MODE);
    process.env.DEEPSEEK_BASE_URL = RUN_MODE === 'hosted' ? assertHostedGatewayUrl(rewritten) : rewritten;
  }
  const options: DeepSeekHarnessOptions = {
    dshBin: DSH_BIN,
    profile: PROFILE,
    patches: patchPaths(),
    dshHome: DSH_HOME,
    cwd: WORKSPACE,
    processCwd: WORKSPACE,
    provider: PROVIDER,
    model: MODEL,
    initializeTimeoutMs: 30_000,
  };
  if (REASONING) options.reasoningEffort = REASONING as DeepSeekHarnessOptions['reasoningEffort'];
  const harness = new DeepSeekHarness(options);
  let failure: unknown;
  try {
    await harness.start();
    const result = await harness.run(PROMPT);
    process.stdout.write(JSON.stringify({
      type: 'final',
      text: result.finalResponse,
      sessionId: result.sessionId,
      finishReason: result.finishReason,
      eventCount: result.events.length,
    }) + '\n');
  } catch (error) {
    failure = error;
  } finally {
    try {
      await harness.close();
    } catch (closeError) {
      if (failure === undefined) failure = closeError;
    }
  }
  if (failure !== undefined) throw failure;
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`[zp-supervisor] ${message}\n`);
  process.exitCode = 1;
});
