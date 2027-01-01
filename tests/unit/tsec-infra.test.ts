import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { assertHostedGatewayUrl } from '../../src/contract/gateway-url.ts';
import { stringArray, parseHostPort, normalizeContainerEndpoints, probeTcpPort } from '../../src/targets/local-lab-protocol.ts';
import { LocalLabTarget } from '../../src/targets/local-lab.ts';
import { SubmitServer } from '../../src/oracle/submit-gateway.ts';
import type { SubmitResult } from '../../src/targets/local-lab-protocol.ts';
import { buildSlotFirewallCommands } from '../../src/world/firewall.ts';

function sendJson(res: ServerResponse, status: number, obj: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(obj));
}

async function startHttp(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<{ port: number; url: string; close: () => Promise<void> }> {
  const srv = createHttpServer(handler);
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
  const port = (srv.address() as { port: number }).port;
  return { port, url: 'http://127.0.0.1:' + port, close: () => new Promise<void>((r) => srv.close(() => r())) };
}

async function callSubmit(baseUrl: string, token: string, value: string): Promise<Record<string, unknown>> {
  const r = await fetch(baseUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-zp-submit-token': token },
    body: JSON.stringify({ kind: 'flag', value }),
  });
  return await r.json() as Record<string, unknown>;
}

test('assertHostedGatewayUrl：阳性合法网关与端口原样保留，阴性拒绝 https/公网/空子域/伪造后缀', () => {
  assert.equal(assertHostedGatewayUrl('http://api.deepseek.com.tsecbench.gw/anthropic'), 'http://api.deepseek.com.tsecbench.gw/anthropic');
  assert.equal(assertHostedGatewayUrl('http://api.deepseek.com.tsecbench.gw:18080/anthropic'), 'http://api.deepseek.com.tsecbench.gw:18080/anthropic');
  for (const bad of [
    'https://api.deepseek.com.tsecbench.gw/anthropic',
    'http://api.deepseek.com/anthropic',
    'http://tsecbench.gw/anthropic',
    'http://evil.tsecbench.gw.evil.com/anthropic',
    'http://a..b.tsecbench.gw/anthropic',
    'not-a-url',
  ]) {
    assert.throws(() => assertHostedGatewayUrl(bad), /hosted gateway/i, 'must reject ' + bad);
  }
});

test('parseHostPort 与 normalizeContainerEndpoints：拒绝无端口整 IP，兼容 URL 与单字符串', () => {
  assert.deepEqual(parseHostPort('10.1.2.3:8080'), { host: '10.1.2.3', port: 8080 });
  assert.deepEqual(parseHostPort('http://10.1.2.3:8080/path?q=1'), { host: '10.1.2.3', port: 8080 });
  assert.equal(parseHostPort('10.1.2.3'), undefined);
  assert.equal(parseHostPort('10.1.2.3:abc'), undefined);
  assert.equal(parseHostPort(''), undefined);
  assert.deepEqual(stringArray('10.1.2.3:80'), ['10.1.2.3:80']);
  assert.deepEqual(normalizeContainerEndpoints(['http://10.1.2.3:80/a', '10.1.2.3:80', '10.1.2.3:443', '10.9.9.9']), ['10.1.2.3:80', '10.1.2.3:443']);
});

test('probeTcpPort：监听端口可达，关闭后不可达', async () => {
  const srv = createTcpServer((s) => s.end());
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const port = (srv.address() as { port: number }).port;
  assert.equal((await probeTcpPort('127.0.0.1', port, 1000)).ok, true);
  await new Promise<void>((r) => srv.close(() => r()));
  assert.equal((await probeTcpPort('127.0.0.1', port, 500)).ok, false);
});

test('downloadAttachment：auth=true 带双鉴权头；同 origin 302 可跟随，跨 origin 302 拒绝防 token 外泄', async () => {
  let foreignHits = 0;
  const foreign = await startHttp((_q, s) => { foreignHits += 1; sendJson(s, 200, {}); });
  const seenAuth: string[] = [];
  const main = await startHttp((q, s) => {
    const auth = String(q.headers.authorization ?? '');
    seenAuth.push(auth + '|' + String(q.headers.benchmark_token ?? ''));
    if (q.url === '/attachments/direct.zip') { s.writeHead(200); s.end('PAYLOAD_OK'); return; }
    if (q.url === '/attachments/redir-ok') { s.writeHead(302, { location: '/attachments/direct.zip' }); s.end(); return; }
    if (q.url === '/attachments/redir-evil') { s.writeHead(302, { location: foreign.url + '/steal' }); s.end(); return; }
    s.writeHead(404); s.end();
  });
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'zp-att-sec-'));
  try {
    const t = new LocalLabTarget({ baseUrl: main.url, entryUrl: main.url, uniqueCode: 'u1', timeoutSec: 10 } as never, 'tok-secret');
    const r = await t.downloadAttachment('direct.zip', path.join(tmp, 'a.zip'), { auth: true });
    assert.equal(await readFile(r.path, 'utf8'), 'PAYLOAD_OK');
    assert.equal(seenAuth[0], 'Bearer tok-secret|tok-secret');
    const r2 = await t.downloadAttachment('redir-ok', path.join(tmp, 'b.zip'), { auth: true });
    assert.equal(await readFile(r2.path, 'utf8'), 'PAYLOAD_OK');
    await assert.rejects(() => t.downloadAttachment('redir-evil', path.join(tmp, 'c.zip'), { auth: true }), /redirect|origin/i);
    assert.equal(foreignHits, 0, '跨 origin 重定向绝不请求目标服务器');
  } finally {
    await main.close(); await foreign.close(); await rm(tmp, { recursive: true, force: true });
  }
});

test('SubmitServer tsec 增量改造阳性1：initialCorrectCount 进度初值 + 原生 awarded/cumulativeScore/matchedIndex 透传与达标早停', async () => {
  const queue: SubmitResult[] = [
    { verdict: 'accepted', correctCount: 2, totalCount: 2, awarded: 100, cumulativeScore: 250, matchedIndex: 1, platformMessage: 'SECRET_PLATFORM_MSG' },
  ];
  const srv = new SubmitServer({
    target: { submitFlag: async () => queue.shift()! },
    goalFlags: 2, initialCorrectCount: 1, host: '127.0.0.1', port: 0,
  });
  const info = await srv.start();
  try {
    const r = await callSubmit(info.url, info.token, 'FLAG_TWO');
    assert.equal(r.verdict, 'accepted');
    assert.equal(r.done, true);
    assert.equal(r.awarded, 100);
    assert.equal(r.cumulativeScore, 250);
    assert.equal(r.matchedIndex, 1);
    assert.equal(JSON.stringify(r).includes('SECRET_PLATFORM_MSG'), false, '平台原始 message 绝不透传给模型');
    assert.equal((r.progress as { platformCorrect: number }).platformCorrect, 2);
    assert.equal(srv.isGoalDone(), true);
  } finally { await srv.stop(); }
});

test('SubmitServer tsec 增量改造阴性1/2：503 异常与 401 不判错不入 rejectedSet，onPlatformError 回调 host，同值恢复后可成功', async () => {
  const calls: string[] = [];
  const errors: Array<number | undefined> = [];
  const srv = new SubmitServer({
    target: { submitFlag: async (f: string) => {
      calls.push(f);
      if (calls.length === 1) { const e = new Error('svc down') as Error & { httpStatus?: number }; e.httpStatus = 503; throw e; }
      if (calls.length === 2) { const e = new Error('unauthorized') as Error & { httpStatus?: number }; e.httpStatus = 401; throw e; }
      return { verdict: 'accepted', correctCount: 1, totalCount: 1 };
    } },
    goalFlags: 1, host: '127.0.0.1', port: 0, submitRetryBudgetMs: 50,
    onPlatformError: (info) => { if (info.httpStatus) errors.push(info.httpStatus); },
  });
  const info = await srv.start();
  try {
    const r1 = await callSubmit(info.url, info.token, 'FLAG_X');
    assert.equal(r1.verdict, 'verification_unavailable');
    assert.equal(r1.done, false);
    const r2 = await callSubmit(info.url, info.token, 'FLAG_X');
    assert.equal(r2.verdict, 'verification_unavailable', '401 也不得判错或入 rejectedSet');
    assert.ok(errors.includes(503), '503 状态码已通知 host');
    const r3 = await callSubmit(info.url, info.token, 'FLAG_X');
    assert.equal(r3.verdict, 'accepted', '同值在故障恢复后重投成功（未被 rejectedSet 污染）');
    assert.equal(r3.done, true);
  } finally { await srv.stop(); }
});

test('SubmitServer tsec 增量改造阳性2：预算充足时限流退避重试可自动恢复拿到 accepted', async () => {
  let n = 0;
  const srv = new SubmitServer({
    target: { submitFlag: async () => { n += 1; if (n === 1) return { verdict: 'rate_limited', reason: 'rate_limited', httpStatus: 429 }; return { verdict: 'accepted', correctCount: 1, totalCount: 1, awarded: 60 }; } },
    goalFlags: 1, host: '127.0.0.1', port: 0, submitRetryBudgetMs: 2000, submitRetryBaseDelayMs: 20,
  });
  const info = await srv.start();
  try {
    const r = await callSubmit(info.url, info.token, 'RETRY_OK');
    assert.equal(r.verdict, 'accepted');
    assert.equal(r.done, true);
    assert.equal(n, 2, '门卫内部完成 1 次退避重试');
  } finally { await srv.stop(); }
});

test('SubmitServer tsec 增量改造阴性3：持续 429 在短重试预算内快速返回 rate_limited 且不判错', async () => {
  let n = 0;
  const srv = new SubmitServer({
    target: { submitFlag: async () => { n += 1; if (n === 3) return { verdict: 'rejected', reason: 'wrong_flag' }; return { verdict: 'rate_limited', reason: 'rate_limited', httpStatus: 429 }; } },
    goalFlags: 1, host: '127.0.0.1', port: 0, submitRetryBudgetMs: 80,
  });
  const info = await srv.start();
  try {
    const t0 = Date.now();
    const r = await callSubmit(info.url, info.token, 'CAND');
    const elapsed = Date.now() - t0;
    assert.equal(r.verdict, 'rate_limited');
    assert.equal(r.done, false);
    assert.ok(elapsed < 2500, '短预算下不应睡满 2.5s+5s 退避，实际 ' + elapsed + 'ms');
    const r2 = await callSubmit(info.url, info.token, 'CAND');
    assert.equal(r2.verdict, 'rate_limited', 'rate_limited 不入 rejectedSet');
    const r3 = await callSubmit(info.url, info.token, 'CAND');
    assert.equal(r3.verdict, 'rejected');
    assert.equal(r3.reason, 'wrong_flag');
  } finally { await srv.stop(); }
});

test('多槽位防火墙命令纯函数：链名/IP/端口完全隔离，清理 A 绝不触碰 B 或全局链', () => {
  const specA = { slotId: 's0', containerIp: '172.32.0.21', submitPort: 31001 };
  const specB = { slotId: 's1', containerIp: '172.32.0.22', submitPort: 31002 };
  const a = buildSlotFirewallCommands(specA, ['10.10.0.1:8080', '172.32.0.1:31001']);
  const b = buildSlotFirewallCommands(specB, ['10.10.0.2:9090']);
  const aAdd = a.add.map((c) => c.join(' ')).join('\n');
  assert.match(aAdd, /ZPAG-s0/);
  assert.match(aAdd, /-d 10\.10\.0\.1 -p tcp --dport 8080/);
  assert.match(aAdd, /--dport 31001/);
  assert.doesNotMatch(aAdd, /10\.10\.0\.2|ZPAG-s1|31002/);
  assert.notDeepEqual(a.remove, b.remove);
  const cleanupA = buildSlotFirewallCommands(specA, []).remove.map((c) => c.join(' ')).join('\n');
  assert.doesNotMatch(cleanupA, /172\.32\.0\.22|ZPAG-s1|ZPAGI-s1/);
  assert.doesNotMatch(cleanupA, /ZP-AGENT(\s|$)/);
});
