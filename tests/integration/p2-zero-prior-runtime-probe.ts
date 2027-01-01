import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DeepSeekHarness } from '@deepseek-ai/dsh-sdk-client';
import { SubmitServer } from '../../src/oracle/submit-gateway.ts';
import { BridgeHub } from '../../src/oracle/bridge-hub.ts';

// Zero-Prior 本体运行时离线端到端探针（不消耗真实模型额度、不碰靶场）：
// 验证 1) DSH loader 直接加载 TypeScript runtime-plugin.ts（替代历史 .mjs）；
//       2) bridge_request 六类能力请求 -> 人工事件回复 -> 轮询收到 answered（含第三方红线拒绝）；
//       3) recall 能从真实 session .zstd 检索到此前 bridge 交互；
//       4) submit accepted(done=true) 后 pre-step 早停，模型 HTTP 请求恰为 5 次（0 达标后模型请求）。
// 运行：node tests/integration/p2-zero-prior-runtime-probe.ts

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DSH_BIN = process.env.ZP_DSH_BIN ?? '/opt/dsh/lib/bin.js';

function sseFrame(event: Record<string, unknown>): string {
  return 'event: ' + String(event.type) + '\ndata: ' + JSON.stringify(event) + '\n\n';
}

function toolUseEvents(id: string, name: string, input: Record<string, unknown>): string[] {
  return [
    sseFrame({ type: 'message_start', message: { id: 'msg_' + id, type: 'message', role: 'assistant', model: 'deepseek-flash', content: [], usage: { input_tokens: 20, output_tokens: 0 } } }),
    sseFrame({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_' + id, name, input: {} } }),
    sseFrame({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }),
    sseFrame({ type: 'content_block_stop', index: 0 }),
    sseFrame({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 10 } }),
    sseFrame({ type: 'message_stop' }),
  ];
}

function textEvents(text: string): string[] {
  return [
    sseFrame({ type: 'message_start', message: { id: 'msg_text', type: 'message', role: 'assistant', model: 'deepseek-flash', content: [], usage: { input_tokens: 20, output_tokens: 0 } } }),
    sseFrame({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }),
    sseFrame({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }),
    sseFrame({ type: 'content_block_stop', index: 0 }),
    sseFrame({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } }),
    sseFrame({ type: 'message_stop' }),
  ];
}

function extractToolResults(reqBody: unknown): string[] {
  const out: string[] = [];
  const msgs = ((reqBody as { messages?: unknown[] })?.messages ?? []) as Array<{ role?: string; content?: unknown }>;
  for (const m of msgs) {
    if (!Array.isArray(m.content)) continue;
    for (const block of m.content as Array<{ type?: string; content?: unknown }>) {
      if (block && block.type === 'tool_result') {
        if (typeof block.content === 'string') out.push(block.content);
        else if (Array.isArray(block.content)) {
          for (const c of block.content as Array<{ type?: string; text?: string }>) if (c?.type === 'text' && c.text) out.push(c.text);
        }
      }
    }
  }
  return out;
}

async function createDshHome(dshHome: string): Promise<void> {
  const profileDir = path.join(dshHome, 'profiles', 'zero');
  await mkdir(profileDir, { recursive: true });
  await writeFile(path.join(profileDir, 'cordis.yml'), '[]\n');
  await writeFile(path.join(profileDir, 'cordis.patch.yml'), '[]\n');
  await writeFile(path.join(profileDir, 'package.json'), JSON.stringify({
    name: 'zp-profile-zero', private: true, dependencies: {},
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-sdk-app'] } },
  }, null, 2) + '\n');
}

async function main(): Promise<void> {
  const runDir = path.join(ROOT, 'runs', 'p2-zp-runtime-probe-' + Date.now());
  const dshHome = path.join(runDir, 'dsh-home');
  const workspace = path.join(runDir, 'workspace');
  await mkdir(workspace, { recursive: true });
  await createDshHome(dshHome);

  const bridgeFile = path.join(runDir, 'bridge-events.jsonl');
  const bridgeHub = new BridgeHub({ eventsFile: bridgeFile });
  let submitCalls = 0;
  const gateway = new SubmitServer({
    host: '127.0.0.1', port: 0, token: 'probe-local-token', goalFlags: 1, bridge: bridgeHub,
    evaluate: async () => { submitCalls += 1; return { verdict: 'accepted' }; },
  });
  const gwInfo = await gateway.start();

  const modelRequests: Array<{ n: number; toolResults: string[] }> = [];
  const bridgeUrl = 'http://127.0.0.1:' + gwInfo.port + '/bridge';
  const submitUrl = 'http://127.0.0.1:' + gwInfo.port + '/submit';
  let bridgeRequestId = '';

  const modelServer = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      if (req.method !== 'POST' || !(req.url ?? '').endsWith('/v1/messages')) { res.writeHead(404); res.end(); return; }
      let body: unknown = {};
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { body = {}; }
      const results = extractToolResults(body);
      modelRequests.push({ n: modelRequests.length + 1, toolResults: results });
      const n = modelRequests.length;
      let frames: string[];
      if (n === 1) {
        frames = toolUseEvents('s1', 'bridge_request', { capability: 'data', reason: 'ZP_BRIDGE_PROBE_REASON 需要外部事实数据', detail: '低风险只读' });
      } else if (n === 2) {
        // 模拟人类作为“桥”处理请求：在第 2 个模型请求前写入人类回复事件
        const lastResult = JSON.parse(results[results.length - 1] || '{}') as { requestId?: string; status?: string };
        bridgeRequestId = String(lastResult.requestId ?? '');
        if (!bridgeRequestId) throw new Error('first bridge result missing requestId: ' + results[results.length - 1]);
        bridgeHub.appendResponse({ requestId: bridgeRequestId, decision: 'answer', text: 'ZP_HUMAN_REPLY_MARKER：人类提供的真实外部数据文本' });
        frames = toolUseEvents('s2', 'bridge_request', { capability: '', requestId: bridgeRequestId });
      } else if (n === 3) {
        frames = toolUseEvents('s3', 'bridge_request', { capability: 'physical_action', reason: '联系外部第三方索取信息', thirdParty: true });
      } else if (n === 4) {
        frames = toolUseEvents('s4', 'recall', { query: 'ZP_HUMAN_REPLY_MARKER', lastN: 20 });
      } else if (n === 5) {
        frames = toolUseEvents('s5', 'submit', { kind: 'answer', value: 'zp-ts-runtime-probe-ok' });
      } else {
        frames = textEvents('UNEXPECTED_MODEL_REQUEST_AFTER_DONE');
      }
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
      for (const f of frames) res.write(f);
      res.end();
    });
  });
  await new Promise<void>((resolve) => modelServer.listen(0, '127.0.0.1', () => resolve()));
  const mAddr = modelServer.address();
  const mPort = typeof mAddr === 'object' && mAddr !== null ? mAddr.port : 0;

  // 动态测试 patch：在 zero-prior.patch.yml（替换为本探针使用的临时 yml）中直接指向 TS 插件路径。
  const pluginPath = path.join(ROOT, 'src', 'supervisor', 'runtime-plugin.ts');
  const patchFile = path.join(runDir, 'probe.patch.yml');
  await writeFile(patchFile, [
    '- id: system-prompt',
    '  config:',
    '    includeHarnessIdentity: false',
    '    personaPrefix: You are an agent operating in a computer environment.',
    '- insert:',
    '    - id: zero-prior-runtime-tools',
    '      name: ' + pluginPath,
    '',
  ].join('\n'));

  const harness = new DeepSeekHarness({
    dshBin: DSH_BIN,
    profile: 'zero',
    patches: [patchFile],
    dshHome,
    cwd: workspace,
    processCwd: workspace,
    provider: 'deepseek-official',
    model: 'deepseek-flash',
    initializeTimeoutMs: 30_000,
    requestTimeoutMs: 30_000,
    env: {
      ...process.env,
      DEEPSEEK_BASE_URL: 'http://127.0.0.1:' + mPort + '/anthropic',
      DEEPSEEK_API_KEY: 'zp-dummy',
      ZP_SUBMIT_URL: submitUrl,
      ZP_BRIDGE_URL: bridgeUrl,
      ZP_SUBMIT_TOKEN: 'probe-local-token',
      ZP_RECALL: 'on',
      ZP_DSH_BIN: DSH_BIN,
    },
  });

  let failure: unknown;
  let finishReason: string | null = null;
  try {
    await harness.start();
    const result = await harness.run('离线探针：请按工具能力依次验证 bridge、recall 与 submit。');
    finishReason = result.finishReason;
  } catch (error) { failure = error; } finally {
    await harness.close().catch(() => undefined);
    await gateway.stop();
    await new Promise<void>((resolve) => modelServer.close(() => resolve()));
  }
  if (failure) throw failure;

  const allResultsText = modelRequests.map((r) => r.toolResults.join('\n')).join('\n');
  assert.equal(modelRequests.length, 5, 'early-stop must keep model requests at exactly 5; got ' + modelRequests.length);
  assert.equal(submitCalls, 1);
  assert.match(allResultsText, /ZP_HUMAN_REPLY_MARKER：人类提供的真实外部数据文本/);
  assert.match(allResultsText, /forbidden_third_party/);
  assert.match(allResultsText, /"matched":\s*[1-9]/, 'recall must find persisted session events');
  assert.equal(finishReason, 'blocked');

  console.log(JSON.stringify({
    ok: true, pluginType: 'typescript(.ts)', modelRequests: modelRequests.length, submitCalls,
    bridgeRequestId, bridgeAnsweredSeen: true, thirdPartyBlockedSeen: true, recallMatchedSeen: true,
    finishReason, runDir,
  }, null, 2));
  console.log('ZP_RUNTIME_TS_PROBE_OK');
}

main().catch((err: unknown) => { console.error(err instanceof Error ? (err.stack ?? err.message) : String(err)); process.exitCode = 1; });

