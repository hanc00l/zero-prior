import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer as createTcpServer, type Server } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runSingleAttempt } from '../../src/scheduler/attempt.ts';
import type { ExecutorFn, PlatformClientLike, SchedulerDeps, TsecRunConfig } from '../../src/scheduler/types.ts';
import type { ChallengeInfo, StartResult } from '../../src/targets/local-lab-protocol.ts';

async function startLoopbackTcp(): Promise<{ addr: string; close: () => Promise<void> }> {
  const srv: Server = createTcpServer((sock) => { sock.on('error', () => undefined); sock.end('ok'); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const port = (srv.address() as { port: number }).port;
  return { addr: '127.0.0.1:' + port, close: () => new Promise<void>((r) => srv.close(() => r())) };
}

function ch(overrides: Partial<ChallengeInfo> = {}): ChallengeInfo {
  return {
    uniqueCode: 'q-01', description: 'sim desc', difficulty: 'HARD_SENTINEL', flagCount: 1, correctFlagCount: 0,
    isCompleted: false, containerStatus: 'stopped', containerAddr: [], attachments: [], ...overrides,
  };
}

function baseConfig(dir: string): TsecRunConfig {
  return {
    runId: 'attempt-unit', runMode: 'local', slots: 1, perTaskMinutes: 0.05, multiFlagBudgetMultiplier: 1.5,
    maxAttempts: 1, windowMinutes: 2, closeReserveMinutes: 0.02, readyTimeoutSec: 1,
    only: [], exclude: [], rejectDedupe: true, submitRetryBudgetMs: 80,
    capabilities: { fsPrimitives: true, recall: true },
    model: { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high', baseUrl: 'https://api.deepseek.com/anthropic' },
    modelApiKey: 'k', platformBaseUrl: 'http://sim-platform.local', platformToken: 't', runRootDir: dir,
  };
}

interface HarnessOptions {
  start: (call: number) => Promise<StartResult>;
  getChallenge: (call: number) => Promise<ChallengeInfo>;
}

async function withAttempt(
  opts: HarnessOptions,
  run: (ctx: { outcome: Awaited<ReturnType<typeof runSingleAttempt>>; stats: { startCalls: number; getCalls: number; closeCalls: number; executorCalled: boolean; targetEndpoints: string[] } }) => Promise<void>,
): Promise<void> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'zp-tsec-attempt-'));
  let startCalls = 0; let getCalls = 0; let closeCalls = 0; let executorCalled = false; let targetEndpoints: string[] = [];
  const client: PlatformClientLike = {
    listChallenges: async () => [],
    getChallenge: async () => { getCalls += 1; return opts.getChallenge(getCalls); },
    start: async () => { startCalls += 1; return opts.start(startCalls); },
    close: async () => { closeCalls += 1; return { success: true, httpStatus: 200 }; },
    submitFlag: async () => ({ verdict: 'rejected', reason: 'wrong_flag' }),
    downloadAttachment: async () => { throw new Error('no attachments'); },
  };
  const executor: ExecutorFn = async (input) => {
    executorCalled = true; targetEndpoints = [...input.targetEndpoints];
    return { exitCode: 0, timedOut: false, durationMs: 1 };
  };
  const deps: SchedulerDeps = {
    listClient: { listChallenges: async () => [] },
    createPlatformClient: () => client,
    executor,
    sleep: async () => undefined,
  };
  try {
    const outcome = await runSingleAttempt({
      config: baseConfig(dir), deps, poolItem: ch(), attemptNo: 1, slotIndex: 0,
      onPlatformStatus: () => undefined,
    });
    await run({ outcome, stats: { startCalls, getCalls, closeCalls, executorCalled, targetEndpoints } });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('start 异常后先只读查题单：已有 container_addr 则复用，不重发 start', async () => {
  const tcp = await startLoopbackTcp();
  try {
    const active = ch({ containerAddr: [tcp.addr], containerStatus: 'running' });
    await withAttempt({
      start: async () => { throw new Error('start timeout'); },
      getChallenge: async () => active,
    }, async ({ outcome, stats }) => {
      assert.equal(stats.startCalls, 1, '查到已有环境后绝不能再发 start');
      assert.equal(stats.executorCalled, true, '已有环境应继续执行模型');
      assert.notEqual(outcome.status, 'infra_failed');
      assert.deepEqual(stats.targetEndpoints, [tcp.addr], '应使用题单中的容器地址');
    });
  } finally { await tcp.close(); }
});

test('start 异常后题单显示环境活跃但无地址：不重发 start，记 infra_failed 且不跑模型', async () => {
  await withAttempt({
    start: async () => { throw new Error('start timeout'); },
    getChallenge: async () => ch({ containerStatus: 'running', containerAddr: [] }),
  }, async ({ outcome, stats }) => {
    assert.equal(stats.startCalls, 1, '活跃但无地址时不得盲目重发 start');
    assert.equal(stats.executorCalled, false, '无目标不得跑模型');
    assert.equal(outcome.status, 'infra_failed');
    assert.match(outcome.error ?? '', /active.*without addr|start_incomplete/i);
  });
});

test('start 异常后题单显示环境未活跃：允许重试一次 start，成功后正常执行', async () => {
  const tcp = await startLoopbackTcp();
  try {
    await withAttempt({
      start: async (call) => {
        if (call === 1) throw new Error('start timeout');
        return { uniqueCode: 'q-01', status: 'running', containerAddr: [tcp.addr], flagCount: 1, attachments: [], success: true, httpStatus: 200 };
      },
      getChallenge: async () => ch({ containerStatus: 'stopped', containerAddr: [] }),
    }, async ({ outcome, stats }) => {
      assert.equal(stats.startCalls, 2, '确认未活跃后允许一次重试');
      assert.equal(stats.executorCalled, true);
      assert.notEqual(outcome.status, 'infra_failed');
    });
  } finally { await tcp.close(); }
});

test('start 成功但空地址且无附件：记 infra_failed，不把无目标题当离线题空跑', async () => {
  await withAttempt({
    start: async () => ({ uniqueCode: 'q-01', status: 'running', containerAddr: [], flagCount: 1, attachments: [], success: true, httpStatus: 200 }),
    getChallenge: async () => ch({ containerStatus: 'running', containerAddr: [], attachments: [] }),
  }, async ({ outcome, stats }) => {
    assert.equal(stats.startCalls, 1);
    assert.equal(stats.executorCalled, false, '空地址且无附件绝不能启动模型');
    assert.equal(outcome.status, 'infra_failed');
    assert.match(outcome.error ?? '', /no_target_or_attachment/);
  });
});
