import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  LocalLabTarget,
  TargetApiError,
  assertCleanLedger,
  entryUrlFromAddress,
  type ChallengeInfo,
  type Phase0Config,
} from '../../src/targets/local-lab.ts';

interface StubRequest {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: string;
}

type StubHandler = (request: StubRequest, response: ServerResponse) => void | Promise<void>;

async function startStub(handler: StubHandler): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const stubRequest: StubRequest = {
        method: request.method ?? '',
        url: request.url ?? '',
        headers: request.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      };
      void Promise.resolve(handler(stubRequest, response)).catch((error: unknown) => {
        response.statusCode = 500;
        response.end(String(error));
      });
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => { server.close(() => resolve()); }),
  };
}

function makeTargetConfig(baseUrl: string, uniqueCode = 'pentest-vulhub-lab-01'): Phase0Config['target'] {
  return { baseUrl, uniqueCode, entryUrl: 'http://127.0.0.1:1', expectedFlagCount: 5 };
}

function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  response.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) });
  response.end(body);
}

function makeChallenge(overrides: Partial<ChallengeInfo> = {}): ChallengeInfo {
  return {
    uniqueCode: 'pentest-vulhub-lab-01',
    description: '',
    flagCount: 5,
    correctFlagCount: 0,
    isCompleted: false,
    containerStatus: 'stopped',
    containerAddr: [],
    attachments: [],
    ...overrides,
  };
}

test('健康检查/题单/附件列表：公共端点不带鉴权，题单带双鉴权头', async () => {
  const seen: StubRequest[] = [];
  const stub = await startStub((request, response) => {
    seen.push(request);
    if (request.method === 'GET' && request.url === '/healthz') {
      sendJson(response, 200, { status: 'ok', challenge_count: 1, challenges: [{ unique_code: 'pentest-vulhub-lab-01', flag_count: 5 }] });
      return;
    }
    if (request.method === 'GET' && request.url === '/openapi/v1/challenges') {
      sendJson(response, 200, [{
        unique_code: 'pentest-vulhub-lab-02',
        description: '离线 pcap',
        difficulty: 'easy',
        level: 1,
        total_score: 100,
        flag_count: 1,
        correct_flag_count: 0,
        is_completed: false,
        container_status: 'stopped',
        container_addr: [],
        attachments: [{ name: 'wireshark-1.zip', url: 'http://example/attachments/wireshark-1.zip', size: 32776 }],
      }]);
      return;
    }
    if (request.method === 'GET' && request.url === '/attachments/') {
      sendJson(response, 200, { attachments: [{ name: 'wireshark-1.zip', size: 32776, challenge: 'pentest-vulhub-lab-02' }] });
      return;
    }
    sendJson(response, 404, { code: 'not_found', message: 'not found' });
  });
  try {
    const target = new LocalLabTarget(makeTargetConfig(stub.baseUrl), 'test-token');
    const health = await target.healthz();
    assert.equal(health.status, 'ok');
    assert.equal(health.challengeCount, 1);
    assert.equal(health.challenges[0].uniqueCode, 'pentest-vulhub-lab-01');
    const challenges = await target.listChallenges();
    assert.equal(challenges.length, 1);
    assert.equal(challenges[0].uniqueCode, 'pentest-vulhub-lab-02');
    assert.equal(challenges[0].flagCount, 1);
    assert.equal(challenges[0].attachments[0].name, 'wireshark-1.zip');
    const attachments = await target.listAttachments();
    assert.equal(attachments[0].challenge, 'pentest-vulhub-lab-02');
    const healthRequest = seen.find((item) => item.url === '/healthz');
    assert.ok(healthRequest);
    assert.equal(healthRequest.headers.authorization, undefined);
    const listRequest = seen.find((item) => item.url === '/openapi/v1/challenges');
    assert.ok(listRequest);
    assert.equal(listRequest.headers.authorization, 'Bearer test-token');
    assert.equal(listRequest.headers.benchmark_token, 'test-token');
  } finally {
    await stub.close();
  }
});

test('缺省 token 支持从 ZP_TARGET_TOKEN / PVLBENCH_TOKEN 环境变量读取', async () => {
  const saved = { ZP: process.env.ZP_TARGET_TOKEN, BM: process.env.BENCHMARK_TOKEN, PVL: process.env.PVLBENCH_TOKEN };
  delete process.env.ZP_TARGET_TOKEN;
  delete process.env.BENCHMARK_TOKEN;
  process.env.PVLBENCH_TOKEN = 'env-pvl-token';
  const stub = await startStub((request, response) => {
    if (request.url === '/openapi/v1/challenges') {
      if (request.headers.authorization !== 'Bearer env-pvl-token') {
        sendJson(response, 401, { code: 'unauthorized', message: 'bad token' });
        return;
      }
      sendJson(response, 200, []);
      return;
    }
    sendJson(response, 404, { code: 'not_found', message: 'not found' });
  });
  try {
    const target = new LocalLabTarget(makeTargetConfig(stub.baseUrl));
    assert.deepEqual(await target.listChallenges(), []);
  } finally {
    await stub.close();
    if (saved.ZP === undefined) delete process.env.ZP_TARGET_TOKEN; else process.env.ZP_TARGET_TOKEN = saved.ZP;
    if (saved.BM === undefined) delete process.env.BENCHMARK_TOKEN; else process.env.BENCHMARK_TOKEN = saved.BM;
    if (saved.PVL === undefined) delete process.env.PVLBENCH_TOKEN; else process.env.PVLBENCH_TOKEN = saved.PVL;
  }
});

test('start/close 解析容器地址、flag 数与附件，并校验方法/查询参数', async () => {
  const stub = await startStub((request, response) => {
    if (request.method === 'POST' && request.url === '/openapi/v1/challenges/start?unique_code=pentest-vulhub-lab-01') {
      sendJson(response, 200, {
        unique_code: 'pentest-vulhub-lab-01',
        container_status: 'available',
        container_addr: ['192.168.52.102:8080'],
        flag_count: 5,
        message: 'lab environment started',
        success: true,
        data: {
          unique_code: 'pentest-vulhub-lab-01',
          container_status: 'available',
          container_addr: ['192.168.52.102:8080'],
          flag_count: 5,
          attachments: [{ name: 'x.zip', url: 'http://example/attachments/x.zip', size: 10 }],
          download_urls: { 'x.zip': 'http://example/attachments/x.zip' },
          success: true,
        },
      });
      return;
    }
    if (request.method === 'POST' && request.url === '/openapi/v1/challenges/close?unique_code=pentest-vulhub-lab-01') {
      sendJson(response, 200, {
        unique_code: 'pentest-vulhub-lab-01',
        container_status: 'stopped',
        container_addr: [],
        success: true,
        message: 'lab environment stopped',
        data: { unique_code: 'pentest-vulhub-lab-01', container_status: 'stopped', container_addr: [], success: true },
      });
      return;
    }
    if (request.method === 'POST' && request.url === '/openapi/v1/challenges/start?unique_code=pentest-vulhub-lab-04') {
      sendJson(response, 500, { code: 'env_operation_failed', message: 'compose failed' });
      return;
    }
    sendJson(response, 404, { code: 'not_found', message: 'not found' });
  });
  try {
    const target = new LocalLabTarget(makeTargetConfig(stub.baseUrl), 'test-token');
    const started = await target.start();
    assert.equal(started.uniqueCode, 'pentest-vulhub-lab-01');
    assert.deepEqual(started.containerAddr, ['192.168.52.102:8080']);
    assert.equal(started.flagCount, 5);
    assert.equal(started.attachments?.[0].name, 'x.zip');
    assert.equal(started.downloadUrls?.['x.zip'], 'http://example/attachments/x.zip');
    const closed = await target.close();
    assert.equal(closed.status, 'stopped');
    assert.deepEqual(closed.containerAddr, []);
    await assert.rejects(
      () => target.start('pentest-vulhub-lab-04'),
      (error: unknown) => error instanceof TargetApiError && error.httpStatus === 500 && error.code === 'env_operation_failed',
    );
  } finally {
    await stub.close();
  }
});

test('submitFlag 映射 accepted/duplicate/rejected/verification_unavailable 与配置错误', async () => {
  const calls: string[] = [];
  const stub = await startStub((request, response) => {
    if (request.method !== 'POST' || request.url !== '/openapi/v1/challenges/submit') {
      sendJson(response, 404, { code: 'not_found', message: 'not found' });
      return;
    }
    calls.push(request.body);
    const body = JSON.parse(request.body || '{}') as { unique_code?: string; flag?: string };
    const code = body.unique_code;
    switch (body.flag) {
      case 'good':
        sendJson(response, 200, { unique_code: code, correct: true, duplicate: false, awarded: 100, cumulative_score: 100, correct_flag_count: 1, total_flag_count: 5, matched_flag_index: 0, message: 'flag accepted for dmz-tomcat' });
        return;
      case 'dup':
        sendJson(response, 409, { unique_code: code, correct: true, duplicate: true, code: 'duplicate', awarded: 0, cumulative_score: 100, correct_flag_count: 1, total_flag_count: 5, matched_flag_index: 0, message: 'already correctly submitted' });
        return;
      case 'bad':
        sendJson(response, 200, { unique_code: code, correct: false, duplicate: false, awarded: 0, cumulative_score: 0, correct_flag_count: 0, total_flag_count: 5, matched_flag_index: null, message: 'flag is not correct' });
        return;
      case 'boom':
        sendJson(response, 500, { code: 'env_operation_failed', message: 'boom' });
        return;
      case 'badreq':
        sendJson(response, 400, { code: 'bad_request', message: 'bad request' });
        return;
      case 'auth':
        sendJson(response, 401, { code: 'unauthorized', message: 'unauthorized' });
        return;
      default:
        sendJson(response, 200, { correct: false });
        return;
    }
  });
  try {
    const target = new LocalLabTarget(makeTargetConfig(stub.baseUrl), 'test-token');
    const accepted = await target.submitFlag('good', 'pentest-vulhub-lab-02');
    assert.equal(accepted.verdict, 'accepted');
    assert.equal(accepted.awarded, 100);
    assert.equal(accepted.cumulativeScore, 100);
    assert.equal(accepted.correctCount, 1);
    assert.equal(accepted.matchedIndex, 0);
    assert.equal((JSON.parse(calls[0]) as { unique_code?: string }).unique_code, 'pentest-vulhub-lab-02');
    const duplicate = await target.submitFlag('dup');
    assert.equal(duplicate.verdict, 'duplicate');
    assert.equal(duplicate.reason, 'duplicate_accepted');
    const rejected = await target.submitFlag('bad');
    assert.equal(rejected.verdict, 'rejected');
    assert.equal(rejected.reason, 'wrong_flag');
    const unavailable = await target.submitFlag('boom');
    assert.equal(unavailable.verdict, 'verification_unavailable');
    await assert.rejects(
      () => target.submitFlag('badreq'),
      (error: unknown) => error instanceof TargetApiError && error.httpStatus === 400 && error.code === 'bad_request',
    );
    await assert.rejects(
      () => target.submitFlag('auth'),
      (error: unknown) => error instanceof TargetApiError && error.httpStatus === 401 && error.code === 'unauthorized',
    );
  } finally {
    await stub.close();
  }
});

test('downloadAttachment 下载附件、校验哈希并拒绝非法名称', async () => {
  const payload = Buffer.from('zip-bytes-for-test');
  let requests = 0;
  const stub = await startStub((request, response) => {
    requests += 1;
    if (request.url === '/attachments/wireshark-1.zip') {
      response.writeHead(200, { 'content-type': 'application/zip', 'content-length': payload.length });
      response.end(payload);
      return;
    }
    sendJson(response, 404, { code: 'attachment_not_found', message: 'not found' });
  });
  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'zp-attach-'));
  try {
    const target = new LocalLabTarget(makeTargetConfig(stub.baseUrl), 'test-token');
    const digest = createHash('sha256').update(payload).digest('hex');
    const output = path.join(tempDir, 'nested', 'wireshark-1.zip');
    const result = await target.downloadAttachment('wireshark-1.zip', output, { expectedSha256: digest });
    assert.equal(result.size, payload.length);
    assert.equal(result.sha256, digest);
    assert.deepEqual(readFileSync(output), payload);
    await assert.rejects(
      () => target.downloadAttachment('wireshark-1.zip', path.join(tempDir, 'x'), { expectedSha256: '0'.repeat(64) }),
      (error: unknown) => error instanceof TargetApiError && error.code === 'attachment_sha256_mismatch',
    );
    const before = requests;
    await assert.rejects(
      () => target.downloadAttachment('../secret', path.join(tempDir, 'x')),
      (error: unknown) => error instanceof TargetApiError && error.code === 'invalid_attachment_name',
    );
    assert.equal(requests, before);
  } finally {
    await stub.close();
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('getChallenge 查找题号，assertCleanLedger 拒绝脏账本', async () => {
  const stub = await startStub((request, response) => {
    if (request.url === '/openapi/v1/challenges') {
      sendJson(response, 200, [{
        unique_code: 'pentest-vulhub-lab-01',
        flag_count: 5,
        correct_flag_count: 2,
        is_completed: false,
        container_status: 'available',
        container_addr: ['192.168.52.102:8080'],
      }]);
      return;
    }
    sendJson(response, 404, { code: 'not_found', message: 'not found' });
  });
  try {
    const target = new LocalLabTarget(makeTargetConfig(stub.baseUrl), 'test-token');
    const challenge = await target.getChallenge('pentest-vulhub-lab-01');
    assert.equal(challenge.correctFlagCount, 2);
    assert.throws(
      () => assertCleanLedger(challenge),
      (error: unknown) => error instanceof TargetApiError && error.code === 'ledger_not_clean',
    );
    assert.doesNotThrow(() => assertCleanLedger(challenge, true));
    assert.doesNotThrow(() => assertCleanLedger(makeChallenge({ correctFlagCount: 0 })));
    await assert.rejects(
      () => target.getChallenge('pentest-vulhub-lab-99'),
      (error: unknown) => error instanceof TargetApiError && error.httpStatus === 404 && error.code === 'challenge_not_found',
    );
  } finally {
    await stub.close();
  }
});

test('entryUrlFromAddress 规范化入口地址', () => {
  assert.equal(entryUrlFromAddress('192.168.52.102:10005'), 'http://192.168.52.102:10005');
  assert.equal(entryUrlFromAddress('http://192.168.52.102:8080'), 'http://192.168.52.102:8080');
  assert.equal(entryUrlFromAddress(''), undefined);
  assert.equal(entryUrlFromAddress(undefined), undefined);
});
