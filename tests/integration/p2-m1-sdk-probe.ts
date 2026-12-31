import assert from 'node:assert/strict';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// P2-M1.0 运行时探针（A 路线）：官方 SDK JSON-RPC 子进程 + 本地 mock 模型端点。
// 目标：验证在无 LlmProxy 情况下，DSH runtime 可被 SDK 驱动，submit accepted 后由
// agent/pre-step 拦截下一模型步（模型请求数必须恰好为 1）。
// 运行：node tests/integration/p2-m1-sdk-probe.ts
// 产物：runs/p2-m1-sdk-probe-<ts>/（gitignored），不访问外网模型与靶场。

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SDK_CLIENT_PATH = '/opt/deepseek-harness/packages/sdk/client/lib/index.js';
const DSH_BIN = '/opt/dsh/lib/bin.js';
const ZERO_PATCH = path.join(ROOT, 'dsh', 'zero-prior.patch.yml');

interface HarnessRunResult {
  sessionId: string;
  finalResponse: string;
  finishReason: string | null;
  events: Array<Record<string, unknown>>;
  notifications: Array<{ method: string; params: Record<string, unknown> }>;
}
interface HarnessLike {
  start(): Promise<void>;
  run(input: string): Promise<HarnessRunResult>;
  close(): Promise<void>;
}
type HarnessCtor = new (options: Record<string, unknown>) => HarnessLike;

interface ModelRequest { url: string; bytes: number; }

function sseFrame(event: Record<string, unknown>): string {
  return `event: ${String(event.type)}\ndata: ${JSON.stringify(event)}\n\n`;
}

function toolCallEvents(): string[] {
  return [
    sseFrame({
      type: 'message_start',
      message: { id: 'msg_probe_1', type: 'message', role: 'assistant', model: 'deepseek-flash', content: [], usage: { input_tokens: 12, output_tokens: 0 } },
    }),
    sseFrame({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_probe_1', name: 'submit', input: {} } }),
    sseFrame({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify({ kind: 'answer', value: 'p2-m1-probe-accepted', note: 'sdk runtime probe' }) } }),
    sseFrame({ type: 'content_block_stop', index: 0 }),
    sseFrame({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 18 } }),
    sseFrame({ type: 'message_stop' }),
  ];
}

function textEvents(text: string): string[] {
  return [
    sseFrame({ type: 'message_start', message: { id: 'msg_probe_2', type: 'message', role: 'assistant', model: 'deepseek-flash', content: [], usage: { input_tokens: 12, output_tokens: 0 } } }),
    sseFrame({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }),
    sseFrame({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }),
    sseFrame({ type: 'content_block_stop', index: 0 }),
    sseFrame({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } }),
    sseFrame({ type: 'message_stop' }),
  ];
}

async function startModelServer(): Promise<{ baseUrl: string; requests: ModelRequest[]; close: () => Promise<void> }> {
  const requests: ModelRequest[] = [];
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const url = request.url ?? '';
      if (request.method === 'POST' && url.endsWith('/v1/messages')) {
        requests.push({ url, bytes: Buffer.concat(chunks).length });
        response.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
        const body = requests.length === 1 ? toolCallEvents() : textEvents('PROBE_SECOND_MODEL_REQUEST');
        for (const frame of body) response.write(frame);
        response.end();
        return;
      }
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: 'not_found' }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise<void>((resolve) => { server.close(() => resolve()); }),
  };
}

async function startSubmitServer(): Promise<{ url: string; token: string; requests: { count: number }; close: () => Promise<void> }> {
  const token = 'p2-m1-submit-token';
  const requests = { count: 0 };
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const supplied = request.headers['x-zp-submit-token'];
      if (request.method !== 'POST' || request.url !== '/submit' || supplied !== token) {
        response.writeHead(401, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: 'unauthorized' }));
        return;
      }
      requests.count += 1;
      const body = Buffer.concat(chunks).toString('utf8');
      let parsed: Record<string, unknown> = {};
      try { parsed = JSON.parse(body) as Record<string, unknown>; } catch { parsed = {}; }
      const responseBody = {
        verdict: 'accepted',
        progress: { goalAccepted: 1, goalRequired: 1, platformCorrect: null, platformTotal: null },
        done: true,
        receivedKind: parsed.kind ?? null,
      };
      const payload = JSON.stringify(responseBody);
      response.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) });
      response.end(payload);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return { url: `http://127.0.0.1:${port}/submit`, token, requests, close: () => new Promise<void>((resolve) => { server.close(() => resolve()); }) };
}

async function createProbeDshHome(dshHome: string): Promise<void> {
  const profileDir = path.join(dshHome, 'profiles', 'zero');
  await mkdir(profileDir, { recursive: true });
  await writeFile(path.join(profileDir, 'cordis.yml'), '[]\n');
  await writeFile(path.join(profileDir, 'cordis.patch.yml'), '[]\n');
  await writeFile(path.join(profileDir, 'package.json'), JSON.stringify({
    name: 'zp-profile-zero',
    private: true,
    dependencies: {},
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-sdk-app'] } },
  }, null, 2) + '\n');
}

async function findSessionFiles(root: string): Promise<string[]> {
  const out: string[] = [];
  async function walk(dir: string): Promise<void> {
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.startsWith('session')) out.push(full);
    }
  }
  await walk(root);
  return out;
}

async function main(): Promise<void> {
  const startedAt = Date.now();
  const runDir = path.join(ROOT, 'runs', `p2-m1-sdk-probe-${Date.now()}`);
  const dshHome = path.join(runDir, 'dsh-home');
  const workspace = path.join(runDir, 'workspace');
  await mkdir(workspace, { recursive: true });
  await createProbeDshHome(dshHome);
  const modelServer = await startModelServer();
  const submitServer = await startSubmitServer();
  const sdk = (await import(pathToFileURL(SDK_CLIENT_PATH).href)) as { DeepSeekHarness: HarnessCtor };
  let harness: HarnessLike | undefined;
  let result: HarnessRunResult | undefined;
  let failure: unknown;
  try {
    harness = new sdk.DeepSeekHarness({
      dshBin: DSH_BIN,
      profile: 'zero',
      patches: [ZERO_PATCH],
      dshHome,
      cwd: workspace,
      processCwd: workspace,
      provider: 'deepseek-official',
      model: 'deepseek-flash',
      initializeTimeoutMs: 30_000,
      requestTimeoutMs: 60_000,
      env: {
        ...process.env,
        DEEPSEEK_BASE_URL: modelServer.baseUrl,
        DEEPSEEK_API_KEY: 'p2-m1-probe-dummy-key',
        DSH_PERMISSION_MODE: 'danger-full-access',
        ZP_SUBMIT_URL: submitServer.url,
        ZP_SUBMIT_TOKEN: submitServer.token,
      },
    });
    await harness.start();
    result = await harness.run('P2-M1.0 运行时探针：请立即调用 submit 工具提交交付物，不要调用其他工具。');
  } catch (error) {
    failure = error;
  } finally {
    if (harness) await harness.close().catch(() => undefined);
    await modelServer.close();
    await submitServer.close();
  }
  if (failure) throw failure;
  assert.ok(result);
  const sessionFiles = await findSessionFiles(path.join(dshHome, 'sessions'));
  const types = result.events.map((event) => String(event.type));
  const eventTypeCounts: Record<string, number> = {};
  for (const type of types) eventTypeCounts[type] = (eventTypeCounts[type] ?? 0) + 1;
  const summary = {
    ok: modelServer.requests.length === 1 && submitServer.requests.count === 1 && sessionFiles.length > 0,
    runDir,
    durationMs: Date.now() - startedAt,
    modelRequests: modelServer.requests.length,
    submitRequests: submitServer.requests.count,
    finishReason: result.finishReason,
    finalResponse: result.finalResponse,
    eventTypeCounts,
    sessionFiles: sessionFiles.map((file) => path.relative(runDir, file)),
    notificationCount: result.notifications.length,
  };
  console.log(JSON.stringify(summary, null, 2));
  assert.equal(modelServer.requests.length, 1, 'pre-step early stop must prevent a second model request');
  assert.equal(submitServer.requests.count, 1, 'submit tool must be called exactly once');
  assert.ok(eventTypeCounts['tool/result'] > 0, 'session events must contain tool/result');
  assert.ok(sessionFiles.length > 0, 'session log must be persisted under dshHome');
}

await main();
