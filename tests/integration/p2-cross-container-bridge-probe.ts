import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { runContainerDsh } from '../../src/world/container.ts';
import { listPendingRequests } from '../../src/oracle/bridge-hub.ts';
import { loadLocalLabConfig } from '../../src/world/config.ts';

// 跨容器 Human Bridge + Recall + fs 原语全链路离线探针：
//   Agent 容器（172.32.0.10）→ 真实 iptables INPUT/FORWARD 白名单 → host 网关（172.32.0.1:8787 /bridge）
//   → 宿主 BridgeHub JSONL 事件 → scripts/bridge.ts CLI 写入人类回复 → Agent poll 收到 → submit 早停。
// 模型端点为宿主机本机 mock（不访问外网模型，不触碰远端靶场）。
// 运行：node tests/integration/p2-cross-container-bridge-probe.ts

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const execFileAsync = promisify(execFile);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function localIpv4(): string {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list ?? []) if (item.family === 'IPv4' && !item.internal) return item.address;
  }
  throw new Error('no non-internal IPv4 found');
}

function sseFrame(ev: Record<string, unknown>): string {
  return 'event: ' + String(ev.type) + '\ndata: ' + JSON.stringify(ev) + '\n\n';
}

function toolUse(id: string, name: string, input: Record<string, unknown>): string[] {
  return [
    sseFrame({ type: 'message_start', message: { id: 'msg_' + id, type: 'message', role: 'assistant', model: 'deepseek-flash', content: [], usage: { input_tokens: 20, output_tokens: 0 } } }),
    sseFrame({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_' + id, name, input: {} } }),
    sseFrame({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }),
    sseFrame({ type: 'content_block_stop', index: 0 }),
    sseFrame({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 10 } }),
    sseFrame({ type: 'message_stop' }),
  ];
}

function textBlock(text: string): string[] {
  return [
    sseFrame({ type: 'message_start', message: { id: 'm_t', type: 'message', role: 'assistant', model: 'deepseek-flash', content: [], usage: { input_tokens: 10, output_tokens: 0 } } }),
    sseFrame({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }),
    sseFrame({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }),
    sseFrame({ type: 'content_block_stop', index: 0 }),
    sseFrame({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 4 } }),
    sseFrame({ type: 'message_stop' }),
  ];
}

function metricsHasRecallCall(body: unknown): boolean {
  const msgs = ((body as { messages?: unknown[] })?.messages ?? []) as Array<{ content?: unknown }>;
  for (const m of msgs) {
    if (!Array.isArray(m.content)) continue;
    for (const b of m.content as Array<{ type?: string; name?: string }>) {
      if (b?.type === 'tool_use' && b?.name === 'recall') return true;
    }
  }
  return false;
}

function lastToolResultText(body: unknown): string {
  const msgs = ((body as { messages?: unknown[] })?.messages ?? []) as Array<{ content?: unknown }>;
  for (let i = msgs.length - 1; i >= 0; i -= 1) {
    const c = msgs[i]?.content;
    if (!Array.isArray(c)) continue;
    for (const b of c as Array<{ type?: string; content?: unknown }>) {
      if (b?.type !== 'tool_result') continue;
      if (typeof b.content === 'string') return b.content;
      if (Array.isArray(b.content)) {
        const texts = (b.content as Array<{ text?: string }>).map((x) => x.text ?? '').filter(Boolean);
        if (texts.length) return texts.join('\n');
      }
    }
  }
  return '';
}

async function main(): Promise<void> {
  const ip = localIpv4();
  const runId = 'cross-bridge-probe-' + Date.now();
  const runDir = path.join(ROOT, 'runs', runId);
  const bridgeFile = path.join(runDir, 'bridge-events.jsonl');
  const fakeKey = 'sk-dummy-cross-bridge-key-abcdef123456';

  let modelCalls = 0;
  let bridgeRequestId = '';
  const modelSrv = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      if (req.method !== 'POST' || !(req.url ?? '').endsWith('/v1/messages')) { res.writeHead(404); res.end(); return; }
      let parsed: unknown = {};
      try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { parsed = {}; }
      modelCalls += 1;
      const prevText = lastToolResultText(parsed);
      let frames: string[];
      if (modelCalls === 1) {
        frames = toolUse('c1', 'bridge_request', { capability: 'access', reason: '请求桥提供外部测试口令', detail: '可逆只读测试' });
      } else if (!bridgeRequestId || prevText.includes('"status":"pending"')) {
        // 人类未回复时返回 pending：模型继续 poll 直到拿到真实人类回复（不伪造、不盲进）
        if (modelCalls > 45) throw new Error('bridge never answered after 45 polls');
        if (!bridgeRequestId) bridgeRequestId = String((JSON.parse(prevText || '{}') as { requestId?: string }).requestId ?? '');
        frames = toolUse('c2', 'bridge_request', { capability: '', requestId: bridgeRequestId });
      } else if (metricsHasRecallCall(parsed) === false) {
        frames = toolUse('c3', 'recall', { query: 'HUMAN_CROSS_BRIDGE', lastN: 20 });
      } else {
        frames = toolUse('c4', 'submit', { kind: 'answer', value: 'HUMAN_CROSS_BRIDGE_SECRET_DATA_7788' });
      }
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
      for (const f of frames) res.write(f);
      res.end();
    });
  });
  await new Promise<void>((resolve) => modelSrv.listen(0, '0.0.0.0', () => resolve()));
  const addr = modelSrv.address();
  const mPort = typeof addr === 'object' && addr !== null ? addr.port : 0;

  // 人类作为桥的异步执行端：后台监听事件文件，用真实 scripts/bridge.ts CLI 回复 pending 请求
  let stopHuman = false;
  const humanLoop = (async () => {
    const replied = new Set<string>();
    while (!stopHuman) {
      for (const p of listPendingRequests(bridgeFile)) {
        if (replied.has(p.requestId)) continue;
        replied.add(p.requestId);
        await execFileAsync(process.execPath, [path.join(ROOT, 'scripts', 'bridge.ts'), 'reply', '--run-dir', runDir, '--request-id', p.requestId, '--decision', 'answer', '--text', 'HUMAN_CROSS_BRIDGE_SECRET_DATA_7788']);
      }
      await sleep(150);
    }
  })();

  const cfg = await loadLocalLabConfig(ROOT);
  cfg.model = { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high', baseUrl: 'http://' + ip + ':' + mPort + '/anthropic' };
  cfg.knowledge = { ...(cfg.knowledge ?? { path: '/opt/kb/kb-resource-dist' }), include: [] }; // 零 KB 纯化（Brief data 行将如实写未挂载）

  let summary: Record<string, unknown> = {};
  try {
    summary = await runContainerDsh(cfg, {
      prompt: [
        'goal: 通过 bridge_request 获取外部口令并调用 submit 提交。',
        'acceptance: 外部提交判定。',
        'deliverable: 外部口令。',
        'scope: 本地验证。',
        'constraints: 仅本地验证。',
        'budget: 2 分钟。',
        'submission: submit 工具。',
        'data: 未挂载外部离线参考资料。',
      ].join('\n'),
      goalFlags: 1,
      runId,
      maxMs: 120_000,
      intentBudgetMs: 120_000,
      mode: 'offline',
      bridge: true,
      recall: true,
      fsPrimitives: true,
      modelApiKey: fakeKey,
      paradigm: 'blackboard-zero',
      evaluateNonFlag: async () => ({ verdict: 'accepted' }),
    });
  } finally {
    stopHuman = true;
    await humanLoop;
    await new Promise<void>((resolve) => modelSrv.close(() => resolve()));
  }

  const manifest = JSON.parse(readFileSync(path.join(runDir, 'run-manifest.json'), 'utf8'));
  const metrics = JSON.parse(readFileSync(path.join(runDir, 'metrics.json'), 'utf8'));
  const runConfigRaw = readFileSync(path.join(runDir, 'run-config.json'), 'utf8');
  const runConfig = JSON.parse(runConfigRaw);
  const runConfigSha = createHash('sha256').update(runConfigRaw).digest('hex');
  const scopeSha = createHash('sha256').update(JSON.stringify(manifest.scope)).digest('hex');
  const summaryRaw = readFileSync(path.join(runDir, 'run-summary.json'), 'utf8');
  const stdoutRaw = readFileSync(path.join(runDir, 'dsh.stdout.jsonl'), 'utf8');

  assert.equal(summary.goalReached, true, 'goalReached must be true: ' + JSON.stringify({ error: summary.error, exitCode: summary.exitCode }));
  assert.equal(summary.timedOut, false);
  assert.equal(metrics.metricsValid, true);
  assert.equal(metrics.modelRequestsAfterGoalDone, 0);
  assert.equal(metrics.toolCounts?.bridge_request >= 2, true, '至少 1 次请求 + 1 次以上 poll');
  assert.equal(metrics.toolCounts?.recall, 1);
  assert.equal(metrics.toolCounts?.submit, 1);
  assert.ok(modelCalls >= 4);
  assert.equal(manifest.promptPurity?.clean, true, 'promptPurity must be clean: ' + JSON.stringify(manifest.promptPurity));
  assert.deepEqual(manifest.capabilities, { bridge: 'interactive-local', recall: true, fsPrimitives: true });
  assert.equal(manifest.runConfig.sha256, runConfigSha);
  assert.equal(manifest.scopeHash, scopeSha);
  assert.equal(manifest.dshVersion, '0.4.1-alpha.1');
  assert.equal(runConfig.rejectDedupe, true);
  assert.equal(runConfig.knowledge.include.length, 0);
  // 业务原值在原始 session Trace 中原样保留（不脱 flag），且能在 recall 中由 Agent 检索到（已在 toolResults 验证）
  const { execFileSync } = await import('node:child_process');
  const { readdirSync } = await import('node:fs');
  const sessRoot = path.join(runDir, 'dsh-home', 'sessions');
  const stack = [sessRoot]; const zfiles: string[] = [];
  while (stack.length) { const cur = stack.pop()!; for (const e of readdirSync(cur, { withFileTypes: true })) { const p = path.join(cur, e.name); if (e.isDirectory()) stack.push(p); else if (e.name.endsWith('.zstd')) zfiles.push(p); } }
  const traceRaw = zfiles.map((f) => execFileSync('zstd', ['-dc', f]).toString('utf8')).join('\n');
  assert.ok(traceRaw.includes('HUMAN_CROSS_BRIDGE_SECRET_DATA_7788'), 'Trace 中原样保留人类桥回复数据');
  assert.equal(summaryRaw.includes(fakeKey) || stdoutRaw.includes(fakeKey), false, 'model key must never be written to summary/stdout');

  console.log(JSON.stringify({
    ok: true, modelCalls, submitTools: metrics.toolCounts, goalReached: summary.goalReached,
    promptPurity: manifest.promptPurity, advertisedTools: metrics.priorAudit?.advertisedTools,
    systemPromptSections: metrics.priorAudit?.systemPromptSections,
    bridgeRequestId, runDir,
  }, null, 2));
  console.log('CROSS_CONTAINER_BRIDGE_PROBE_OK');
}

main().catch((err: unknown) => { console.error(err instanceof Error ? (err.stack ?? err.message) : String(err)); process.exitCode = 1; });

