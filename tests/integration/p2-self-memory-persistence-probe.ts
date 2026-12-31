import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { runContainerDsh } from '../../src/world/container.ts';
import { loadLocalLabConfig } from '../../src/world/config.ts';

// 持久自我工作空间（Earned Prior 土壤）跨轮端到端离线探针（真实 Docker，本地 mock 模型，不碰外网模型与靶场）：
//   第 1 轮：在全新 workspace/DSH_HOME 下把标记写入 /persist；
//   第 2 轮（同 pool，全新 workspace/DSH_HOME）：从 /persist 读回标记并提交给 Oracle 判 accepted；
//   第 3 轮（不同 pool）：/persist 中不存在该文件，验证跨池隔离；
// 并验证：池目录里只有 Agent 自己写的文件（零 host 文件）、manifest memory 谱系哈希衔接、promptPurity.clean=true。

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const MARKER = 'EARNED_BY_SELF_MARKER_9911';

function localIpv4(): string {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list ?? []) if (item.family === 'IPv4' && !item.internal) return item.address;
  }
  throw new Error('no non-internal IPv4 found');
}

function sse(ev: Record<string, unknown>): string {
  return 'event: ' + String(ev.type) + '\ndata: ' + JSON.stringify(ev) + '\n\n';
}

function toolUse(id: string, name: string, input: Record<string, unknown>): string[] {
  return [
    sse({ type: 'message_start', message: { id: 'm_' + id, type: 'message', role: 'assistant', model: 'deepseek-flash', content: [], usage: { input_tokens: 15, output_tokens: 0 } } }),
    sse({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'tu_' + id, name, input: {} } }),
    sse({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }),
    sse({ type: 'content_block_stop', index: 0 }),
    sse({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 8 } }),
    sse({ type: 'message_stop' }),
  ];
}

function textOut(text: string): string[] {
  return [
    sse({ type: 'message_start', message: { id: 'mt', type: 'message', role: 'assistant', model: 'deepseek-flash', content: [], usage: { input_tokens: 10, output_tokens: 0 } } }),
    sse({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }),
    sse({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }),
    sse({ type: 'content_block_stop', index: 0 }),
    sse({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 4 } }),
    sse({ type: 'message_stop' }),
  ];
}

function allToolResults(body: unknown): string[] {
  const out: string[] = [];
  const msgs = ((body as { messages?: unknown[] })?.messages ?? []) as Array<{ content?: unknown }>;
  for (const m of msgs) {
    if (!Array.isArray(m.content)) continue;
    for (const b of m.content as Array<{ type?: string; content?: unknown }>) {
      if (b?.type !== 'tool_result') continue;
      if (typeof b.content === 'string') out.push(b.content);
      else if (Array.isArray(b.content)) {
        for (const c of b.content as Array<{ type?: string; text?: string }>) if (c?.type === 'text' && c.text) out.push(c.text);
      }
    }
  }
  return out;
}

function hasUserTag(body: unknown, tag: string): boolean {
  const msgs = ((body as { messages?: unknown[] })?.messages ?? []) as Array<{ role?: string; content?: unknown }>;
  return msgs.some((m) => m.role === 'user' && JSON.stringify(m.content).includes(tag));
}

async function main(): Promise<void> {
  const ip = localIpv4();
  const pool = ('probe' + Date.now().toString(36).slice(-7));
  const otherPool = pool + 'o';
  const poolDir = path.join(ROOT, 'state', 'self-workspace', pool);
  const otherDir = path.join(ROOT, 'state', 'self-workspace', otherPool);
  const submittedValues: string[] = [];

  // 本地 mock 模型：按 Brief 中的 RUN_TAG_ONE / RUN_TAG_TWO 分支行动
  const srv = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      if (req.method !== 'POST' || !(req.url ?? '').endsWith('/v1/messages')) { res.writeHead(404); res.end(); return; }
      let body: unknown = {};
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { body = {}; }
      const results = allToolResults(body);
      let frames: string[];
      if (hasUserTag(body, 'RUN_TAG_ONE')) {
        if (results.length === 0) {
          frames = toolUse('w1', 'bash', { description: 'write own note to persist', command: "printf '%s' '" + MARKER + "' > /persist/self_note.txt" });
        } else {
          frames = toolUse('w2', 'submit', { kind: 'answer', value: 'ROUND_ONE_DONE' });
        }
      } else {
        // RUN_TAG_TWO：读取 /persist 并把读到的字符串提交；若提交被拒则结束本轮
        const lastResult = results[results.length - 1] ?? '';
        if (results.length === 0) {
          frames = toolUse('r1', 'bash', { description: 'read persist note', command: 'cat /persist/self_note.txt 2>/dev/null || echo NO_PERSIST_FILE' });
        } else if (lastResult.includes('"verdict":"rejected"')) {
          frames = textOut('GAVE_UP_REJECTED');
        } else {
          const val = lastResult.includes(MARKER) ? MARKER : 'UNEXPECTED_OR_MISSING';
          frames = toolUse('r2', 'submit', { kind: 'answer', value: val });
        }
      }
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
      for (const f of frames) res.write(f);
      res.end();
    });
  });
  await new Promise<void>((resolve) => srv.listen(0, '0.0.0.0', () => resolve()));
  const mPort = (srv.address() as { port: number }).port;

  const baseCfg = await loadLocalLabConfig(ROOT);
  baseCfg.model = { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high', baseUrl: 'http://' + ip + ':' + mPort + '/anthropic' };
  baseCfg.knowledge = { path: '/opt/kb/kb-resource-dist', exclude: ['playbook-tsec'], include: [] };

  try {
    // --- 第 1 轮：同 pool 空土壤起步，写入自己的内容 ---
    const runId1 = 'self-mem-r1-' + Date.now();
    const s1 = await runContainerDsh(baseCfg, {
      prompt: 'goal: RUN_TAG_ONE\nacceptance: 提交即判。\ndata: 持久目录 /persist 跨会话保留；其中若已有内容，均来自前序会话写入。未挂载外部离线参考资料。\nsubmission: submit',
      goalFlags: 1, modelApiKey: 'zp-dummy-local-mock-key-123', runId: runId1, maxMs: 90_000, mode: 'offline', memoryPool: pool,
      evaluateNonFlag: async ({ value }) => { submittedValues.push(value); return value === 'ROUND_ONE_DONE' ? { verdict: 'accepted' } : { verdict: 'rejected' }; },
    });
    assert.equal(s1.goalReached, true, 'round 1 must reach goal');

    // --- 第 2 轮：同 pool，全新 DSH_HOME/workspace，从 /persist 读回第 1 轮写的标记 ---
    const runId2 = 'self-mem-r2-' + Date.now();
    const s2 = await runContainerDsh(baseCfg, {
      prompt: 'goal: RUN_TAG_TWO\nacceptance: 外部精确判定。\ndata: 持久目录 /persist 跨会话保留；其中若已有内容，均来自前序会话写入。未挂载外部离线参考资料。\nsubmission: submit',
      goalFlags: 1, modelApiKey: 'zp-dummy-local-mock-key-123', runId: runId2, maxMs: 90_000, mode: 'offline', memoryPool: pool,
      evaluateNonFlag: async ({ value }) => { submittedValues.push(value); return value === MARKER ? { verdict: 'accepted' } : { verdict: 'rejected' }; },
    });
    assert.equal(s2.goalReached, true, 'round 2 must recover marker from /persist and pass oracle');
    assert.ok(submittedValues.includes(MARKER), 'round 2 submitted value must equal marker written in round 1');

    // --- 第 3 轮：不同 pool，隔离性验证 ---
    const runId3 = 'self-mem-r3-' + Date.now();
    const s3 = await runContainerDsh(baseCfg, {
      prompt: 'goal: RUN_TAG_TWO\nacceptance: 外部精确判定。\ndata: 持久目录 /persist 跨会话保留。\nsubmission: submit',
      goalFlags: 1, modelApiKey: 'zp-dummy-local-mock-key-123', runId: runId3, maxMs: 90_000, mode: 'offline', memoryPool: otherPool,
      evaluateNonFlag: async () => ({ verdict: 'rejected', reason: 'wrong_answer' }),
    });
    assert.equal(s3.goalReached, false, 'isolated pool must NOT contain marker from another pool');

    // --- 核查池目录纯净性（只含 Agent 写的 self_note.txt，无任何 host 文件）与 manifest 谱系 ---
    const filesInPool = fs.readdirSync(poolDir);
    assert.deepEqual(filesInPool, ['self_note.txt'], 'pool must contain ONLY agent-written bytes, got: ' + JSON.stringify(filesInPool));
    const m1 = JSON.parse(fs.readFileSync(path.join(ROOT, 'runs', runId1, 'run-manifest.json'), 'utf8'));
    const m2 = JSON.parse(fs.readFileSync(path.join(ROOT, 'runs', runId2, 'run-manifest.json'), 'utf8'));
    assert.equal(m1.memory.initiallyEmpty, true);
    assert.equal(m2.memory.initiallyEmpty, false);
    assert.equal(m2.memory.pre.sha256, m1.memory.post.sha256, 'round 2 preDigest must equal round 1 postDigest');
    assert.equal(m2.promptPurity.clean, true);
    assert.ok(m2.intent.brief.includes('跨会话保留'));
    // 验证容器 /workspace 与 DSH_HOME 确实每轮不同（持久性只来自 /persist）
    assert.notEqual(m1.intent.briefSha256, m2.intent.briefSha256);
    assert.ok(!fs.existsSync(path.join(ROOT, 'runs', runId2, 'workspace', 'self_note.txt')), 'workspace must be fresh per run');

    console.log(JSON.stringify({
      ok: true, pool: 'cleaned-after-probe',
      round1: { initiallyEmpty: m1.memory.initiallyEmpty, postFiles: m1.memory.post.fileCount },
      round2: { initiallyEmpty: m2.memory.initiallyEmpty, preMatchesPrevPost: m2.memory.pre.sha256 === m1.memory.post.sha256, recoveredMarker: true },
      isolatedPoolGoalReached: s3.goalReached, poolContainedOnlyAgentFile: true, promptPurityClean: m2.promptPurity.clean,
    }, null, 2));
    console.log('SELF_MEMORY_PERSISTENCE_PROBE_OK');
  } finally {
    srv.close();
    fs.rmSync(poolDir, { recursive: true, force: true });
    fs.rmSync(otherDir, { recursive: true, force: true });
    // 清理空测试锁目录，保留 state 目录结构
    try { fs.rmSync(path.join(ROOT, 'state'), { recursive: true, force: false }); } catch { /* 非空则保留 */ }
  }
}

main().catch((err: unknown) => { console.error(err instanceof Error ? (err.stack ?? err.message) : String(err)); process.exitCode = 1; });

