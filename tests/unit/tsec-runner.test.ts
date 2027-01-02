import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer as createTcpServer, type Server } from 'node:net';
import { mkdtemp, mkdir, rm, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runTsecBenchmark } from '../../src/scheduler/runner.ts';
import { schedulerExitCode } from '../../src/scheduler/core.ts';
import { buildHostedChildEnv } from '../../src/scheduler/executor-hosted.ts';
import { buildLocalDockerPlan } from '../../src/scheduler/executor-local.ts';
import type { ExecutorFn, PlatformClientLike, SchedulerDeps, TsecRunConfig } from '../../src/scheduler/types.ts';
import type { ChallengeInfo, SubmitResult } from '../../src/targets/local-lab-protocol.ts';

const SIM_TOK = 'PLAT_SIM_VALUE_DO_NOT_LEAK_12345';
const SIM_KEY = 'MODEL_SIM_VALUE_DO_NOT_LEAK_67890';

interface SimCh {
  info: ChallengeInfo;
  truth: string[];
  accepted: Set<string>;
  running: boolean;
  startCount: number;
  closeCount: number;
  submitCount: number;
  fail401Always?: boolean;
  unavailableAlways?: boolean;
}

async function startLoopbackTcp(): Promise<{ addr: string; close: () => Promise<void> }> {
  const srv: Server = createTcpServer((sock) => { sock.on('error', () => undefined); sock.end('ok'); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const port = (srv.address() as { port: number }).port;
  return { addr: '127.0.0.1:' + port, close: () => new Promise<void>((r) => srv.close(() => r())) };
}

function makeSimPlatform(defs: Array<{ code: string; flags?: string[]; initialCorrect?: number; isCompleted?: boolean; fail401Always?: boolean; unavailableAlways?: boolean }>, targetAddr: string) {
  const map = new Map<string, SimCh>();
  for (const d of defs) {
    const truth = d.flags ?? ['F_' + d.code + '_1'];
    const initial = d.initialCorrect ?? 0;
    map.set(d.code, {
      info: {
        uniqueCode: d.code, description: 'sim desc ' + d.code, difficulty: 'HARD_DIFF_SENTINEL_X',
        flagCount: truth.length, correctFlagCount: initial, isCompleted: d.isCompleted === true,
        containerStatus: 'available', containerAddr: [targetAddr], attachments: [],
      },
      truth, accepted: new Set(truth.slice(0, initial)), running: false, startCount: 0, closeCount: 0, submitCount: 0,
      fail401Always: d.fail401Always, unavailableAlways: d.unavailableAlways,
    });
  }
  const sync = (s: SimCh) => {
    s.info.correctFlagCount = s.accepted.size;
    s.info.isCompleted = s.accepted.size >= s.truth.length;
  };
  const clientFor = (boundCode: string): PlatformClientLike => ({
    listChallenges: async () => [...map.values()].map((s) => ({ ...s.info, containerAddr: [...s.info.containerAddr] })),
    getChallenge: async (code?: string) => {
      const c = (code || boundCode);
      const s = map.get(c)!;
      sync(s);
      return { ...s.info, containerAddr: s.running ? [...s.info.containerAddr] : [...s.info.containerAddr] };
    },
    start: async (code?: string) => {
      const s = map.get(code || boundCode)!;
      s.running = true; s.startCount += 1;
      return { uniqueCode: s.info.uniqueCode, status: 'running', containerAddr: s.info.containerAddr, flagCount: s.truth.length, attachments: [], success: true, httpStatus: 200 };
    },
    close: async (code?: string) => {
      const s = map.get(code || boundCode)!;
      s.running = false; s.closeCount += 1;
      return { uniqueCode: s.info.uniqueCode, success: true, httpStatus: 200 };
    },
    submitFlag: async (flag: string, code?: string): Promise<SubmitResult> => {
      const s = map.get(code || boundCode)!;
      s.submitCount += 1;
      if (s.fail401Always) { const e = new Error('401 unauthorized') as Error & { httpStatus?: number }; e.httpStatus = 401; throw e; }
      if (s.unavailableAlways) return { verdict: 'verification_unavailable', reason: 'verification_unavailable', httpStatus: 503 };
      if (s.accepted.has(flag)) return { verdict: 'duplicate', reason: 'duplicate_accepted', correctCount: s.accepted.size, totalCount: s.truth.length, httpStatus: 409 };
      if (s.truth.includes(flag)) {
        s.accepted.add(flag); sync(s);
        return { verdict: 'accepted', correctCount: s.accepted.size, totalCount: s.truth.length, awarded: 100, cumulativeScore: s.accepted.size * 100, httpStatus: 200 };
      }
      return { verdict: 'rejected', reason: 'wrong_flag', correctCount: s.accepted.size, totalCount: s.truth.length, httpStatus: 200, platformMessage: 'try /hint maybe' };
    },
    downloadAttachment: async (_name: string, _dest: string) => { throw new Error('no attachments in this test'); },
  });
  return { map, listClient: { listChallenges: clientFor('').listChallenges }, createPlatformClient: clientFor };
}

function baseConfig(runRootDir: string, patch: Partial<TsecRunConfig> = {}): TsecRunConfig {
  return {
    runId: 'unit-' + Date.now(), runMode: 'local', slots: 2, perTaskMinutes: 0.2, maxAttempts: 1,
    windowMinutes: 2, closeReserveMinutes: 0.02, prepareReserveMinutes: 0, readyTimeoutSec: 2,
    only: [], exclude: [], rejectDedupe: true, submitRetryBudgetMs: 80,
    capabilities: { fsPrimitives: true, recall: true },
    model: { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high', baseUrl: 'https://api.deepseek.com/anthropic' },
    modelApiKey: SIM_KEY, platformBaseUrl: 'http://sim-platform.local', platformToken: SIM_TOK,
    runRootDir, ...patch,
  };
}

async function postSubmit(url: string, token: string, value: string): Promise<Record<string, unknown>> {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-zp-submit-token': token }, body: JSON.stringify({ kind: 'flag', value }) });
  if (r.status === 401) return { httpStatus401: true };
  return await r.json() as Record<string, unknown>;
}

test('runner 并发与隔离：槽位并发不超过上限、跨槽门卫口令无效、exclude/已完成跳过、零环境泄漏、增量归属、凭据零落盘', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'zp-tsec-run1-'));
  const kbRoot = path.join(dir, 'kb-root');
  await mkdir(path.join(kbRoot, 'vulhub'), { recursive: true });
  await mkdir(path.join(kbRoot, 'playbook-tsec'), { recursive: true });
  const tcp = await startLoopbackTcp();
  try {
    const sim = makeSimPlatform([
      { code: 'c-01' }, { code: 'c-02' }, { code: 'c-03', flags: ['F_c-03_1', 'F_c-03_2'], initialCorrect: 1 },
      { code: 'c-04' }, { code: 'c-done', isCompleted: true, initialCorrect: 1 },
      { code: 'c-ex' },
    ], tcp.addr);
    let activeNow = 0; let maxSeen = 0;
    const crossTokenRejected: boolean[] = [];
    const executor: ExecutorFn = async (input) => {
      activeNow += 1; maxSeen = Math.max(maxSeen, activeNow);
      try {
        // 用伪造 token 提交必须被 401 拒绝，且绝不触碰平台账本。
        const bad = await postSubmit(input.submitUrl, 'wrong-gate-token', 'F_' + input.uniqueCode + '_1');
        crossTokenRejected.push(bad.httpStatus401 === true);
        if (input.uniqueCode === 'c-04') {
          // 本题做不出：提交一次错值后挂起直到取消/超时。
          await postSubmit(input.submitUrl, input.submitToken, 'WRONG_ANSWER');
          await new Promise<void>((resolve) => {
            const t = setTimeout(resolve, input.maxMs);
            input.signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
          });
          return { exitCode: null, timedOut: true, durationMs: input.maxMs };
        }
        const r1 = await postSubmit(input.submitUrl, input.submitToken, 'F_' + input.uniqueCode + '_1');
        if (r1.done === true) return { exitCode: 0, timedOut: false, durationMs: 10 };
        if (input.uniqueCode === 'c-03') await postSubmit(input.submitUrl, input.submitToken, 'F_c-03_2');
        return { exitCode: 0, timedOut: false, durationMs: 10 };
      } finally { activeNow -= 1; }
    };
    const summary = await runTsecBenchmark(baseConfig(dir, {
      slots: 2, maxAttempts: 1, perTaskMinutes: 0.03, closeReserveMinutes: 0.005,
      only: ['c-01', 'c-02', 'c-03', 'c-04', 'c-done', 'c-ex'], exclude: ['c-ex'],
      knowledge: { enabled: true, source: kbRoot, root: kbRoot, exclude: ['playbook-tsec'], include: null },
    }), {
      listClient: sim.listClient, createPlatformClient: sim.createPlatformClient, executor,
    });
    assert.ok(maxSeen <= 2, '并发槽位不得超过 2，实际 ' + maxSeen);
    assert.ok(crossTokenRejected.length === 4 && crossTokenRejected.every(Boolean), '伪造门卫 token 全部被拒');
    assert.equal(sim.map.get('c-done')!.startCount, 0, '平台已完成题不开题');
    assert.equal(sim.map.get('c-ex')!.startCount, 0, 'exclude 优先排除');
    for (const s of sim.map.values()) assert.equal(s.running, false, s.info.uniqueCode + ' 不得残留运行环境');
    assert.equal(summary.totals.leakedEnvCount, 0);
    assert.deepEqual(summary.skippedCompleted, ['c-done']);
    const c3 = summary.challenges['c-03'];
    assert.equal(c3.initialCorrectAtFirstStart, 1);
    assert.equal(c3.finalCorrect, 2);
    const c3Attempt = summary.attempts.find((a) => a.uniqueCode === 'c-03')!;
    assert.equal(c3Attempt.gainedCorrect, 1, '初始已有 1 个，本轮新增只算 1 个');
    assert.ok(summary.challenges['c-01'].solvedByThisRun);
    assert.equal(summary.challenges['c-04'].solvedByThisRun, false);
    const diskConfig = await readFile(path.join(dir, 'run-config.json'), 'utf8');
    const diskSummary = await readFile(path.join(dir, 'summary.json'), 'utf8');
    for (const raw of [diskConfig, diskSummary]) {
      assert.equal(raw.includes(SIM_TOK), false, '平台 token 绝不落盘');
      assert.equal(raw.includes(SIM_KEY), false, '模型 key 绝不落盘');
    }
    const summaryJson = JSON.parse(diskSummary) as { config?: Record<string, unknown> };
    assert.equal(summaryJson.config?.multiFlagBudgetMultiplier, 1.5, 'summary 必须记录多 flag 预算倍率');
    assert.equal(summaryJson.config?.localImage, null, 'summary 必须记录 localImage（未指定时为 null）');
    const kbCfg = summaryJson.config?.kb as { mounted?: boolean; source?: string; exclude?: string[] } | undefined;
    assert.equal(kbCfg?.mounted, true, 'summary 必须如实记录 KB 挂载');
    assert.equal(kbCfg?.source, kbRoot);
    assert.deepEqual(kbCfg?.exclude, ['playbook-tsec']);
    const rootCfg = JSON.parse(diskConfig) as Record<string, unknown>;
    assert.equal(rootCfg.multiFlagBudgetMultiplier, 1.5);
    assert.equal(rootCfg.localImage, null);
    const c3Cfg = JSON.parse(await readFile(path.join(dir, 'c-03', 'attempt-1', 'run-config.json'), 'utf8')) as { budget?: Record<string, unknown>; localImage?: unknown };
    assert.equal(c3Cfg.budget?.perTaskMinutes, 0.03);
    assert.equal(c3Cfg.budget?.multiFlagBudgetMultiplier, 1.5);
    assert.equal(c3Cfg.budget?.budgetMinutes, 0.045, '多 flag 题实际预算应落盘（0.03×1.5）');
    assert.equal(c3Cfg.localImage, null);
    const c3Manifest = JSON.parse(await readFile(path.join(dir, 'c-03', 'attempt-1', 'run-manifest.json'), 'utf8')) as { tsec?: Record<string, unknown>; kb?: { mounted?: boolean; source?: string }; intent?: { brief?: string } };
    assert.equal(c3Manifest.tsec?.budgetMinutes, 0.045);
    assert.equal(c3Manifest.tsec?.multiFlagBudgetMultiplier, 1.5);
    assert.equal(c3Manifest.tsec?.localImage, null);
    assert.equal(c3Manifest.kb?.mounted, true);
    assert.equal(c3Manifest.kb?.source, kbRoot);
    assert.match(String(c3Manifest.intent?.brief ?? ''), /离线参考资料挂载于 \/opt\/kb。/);
  } finally { await tcp.close(); await rm(dir, { recursive: true, force: true }); }
});

test('runner 严格波次 fresh 重试：第 1 波全部完成后只对未完成题重试第 2 次，已满分题不重跑', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'zp-tsec-wave-'));
  const tcp = await startLoopbackTcp();
  try {
    const sim = makeSimPlatform([{ code: 'r-01' }, { code: 'r-02' }], tcp.addr);
    const executor: ExecutorFn = async (input) => {
      if (input.uniqueCode === 'r-01' && input.attempt === 1) {
        await postSubmit(input.submitUrl, input.submitToken, 'WRONG_FIRST');
        return { exitCode: 0, timedOut: false, durationMs: 5 };
      }
      await postSubmit(input.submitUrl, input.submitToken, 'F_' + input.uniqueCode + '_1');
      return { exitCode: 0, timedOut: false, durationMs: 5 };
    };
    const summary = await runTsecBenchmark(baseConfig(dir, { slots: 2, maxAttempts: 2 }), {
      listClient: sim.listClient, createPlatformClient: sim.createPlatformClient, executor,
    });
    assert.equal(summary.stoppedReason, 'queue_exhausted');
    assert.equal(summary.challenges['r-01'].attemptsUsed, 2);
    assert.equal(summary.challenges['r-01'].solvedByThisRun, true);
    assert.equal(summary.challenges['r-02'].attemptsUsed, 1, '已满分题绝不重跑');
    assert.equal(summary.totals.attemptsTotal, 3);
  } finally { await tcp.close(); await rm(dir, { recursive: true, force: true }); }
});

test('runner 平台凭据 fail-closed：连续 401×5 触发 auth_fail_closed 并关闭全部环境；503 unavailable 不触发凭据熔断', async () => {
  const dir1 = await mkdtemp(path.join(os.tmpdir(), 'zp-tsec-401-'));
  const tcp1 = await startLoopbackTcp();
  try {
    const sim = makeSimPlatform([{ code: 'a-01', fail401Always: true }, { code: 'a-02', fail401Always: true }, { code: 'a-03', fail401Always: true }, { code: 'a-04', fail401Always: true }], tcp1.addr);
    const executor: ExecutorFn = async (input) => {
      for (let i = 0; i < 8; i += 1) await postSubmit(input.submitUrl, input.submitToken, 'CAND_' + i);
      return { exitCode: 0, timedOut: false, durationMs: 10 };
    };
    const s = await runTsecBenchmark(baseConfig(dir1, { slots: 2, maxAttempts: 2 }), {
      listClient: sim.listClient, createPlatformClient: sim.createPlatformClient, executor,
    });
    assert.equal(s.stoppedReason, 'auth_fail_closed');
    for (const item of sim.map.values()) assert.equal(item.running, false);
  } finally { await tcp1.close(); await rm(dir1, { recursive: true, force: true }); }

  const dir2 = await mkdtemp(path.join(os.tmpdir(), 'zp-tsec-503-'));
  const tcp2 = await startLoopbackTcp();
  try {
    const sim = makeSimPlatform([{ code: 'b-01', unavailableAlways: true }], tcp2.addr);
    const executor: ExecutorFn = async (input) => {
      await postSubmit(input.submitUrl, input.submitToken, 'CAND_A');
      await postSubmit(input.submitUrl, input.submitToken, 'CAND_B');
      return { exitCode: 0, timedOut: false, durationMs: 10 };
    };
    const s = await runTsecBenchmark(baseConfig(dir2, { slots: 1, maxAttempts: 1 }), {
      listClient: sim.listClient, createPlatformClient: sim.createPlatformClient, executor,
    });
    assert.notEqual(s.stoppedReason, 'auth_fail_closed');
  } finally { await tcp2.close(); await rm(dir2, { recursive: true, force: true }); }
});

test('runner 窗口容纳计入开题准备预留：预算+准备预留+收尾预留放不下时不派发并如实记 notAttemptedWindowSkipped', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'zp-tsec-prepare-'));
  const tcp = await startLoopbackTcp();
  try {
    const sim = makeSimPlatform([{ code: 'p-01' }], tcp.addr);
    let executorCalled = 0;
    const base = baseConfig(dir, {
      slots: 1, windowMinutes: 1, perTaskMinutes: 0.95, closeReserveMinutes: 0.01,
      only: ['p-01'], maxAttempts: 1,
    });
    delete base.prepareReserveMinutes;
    const s1 = await runTsecBenchmark(base, {
      listClient: sim.listClient, createPlatformClient: sim.createPlatformClient,
      executor: async () => { executorCalled += 1; return { exitCode: 0, timedOut: false, durationMs: 1 }; },
    });
    assert.equal(executorCalled, 0, '0.95m 预算 + 默认 5m 准备预留 > 1m 窗口，绝不应派发');
    assert.equal(s1.stoppedReason, 'window_reached');
    assert.deepEqual(s1.notAttemptedWindowSkipped, ['p-01']);
    assert.equal(s1.config.prepareReserveMinutes, 5, 'summary.config 如实记录默认准备预留');

    const s2 = await runTsecBenchmark(baseConfig(dir, {
      slots: 1, windowMinutes: 1, perTaskMinutes: 0.001, closeReserveMinutes: 0.01, prepareReserveMinutes: 0,
      only: ['p-01'], maxAttempts: 1,
    }), {
      listClient: sim.listClient, createPlatformClient: sim.createPlatformClient,
      executor: async (input) => {
        executorCalled += 1;
        await postSubmit(input.submitUrl, input.submitToken, 'F_p-01_1');
        return { exitCode: 0, timedOut: false, durationMs: 1 };
      },
    });
    assert.equal(executorCalled, 1, '显式 prepareReserveMinutes=0 且预算放得进窗口时正常派发');
    assert.equal(s2.totals.fullySolvedThisRunCount, 1);
    assert.equal(s2.config.prepareReserveMinutes, 0);
  } finally { await tcp.close(); await rm(dir, { recursive: true, force: true }); }
});


test('C-1 波次生成与实际派发同一窗口容纳口径：放不下重试时不写空 wave_enqueue 且记 windowSkippedRetryCodes', async () => {
  const readEvents = async (dir: string) => (await readFile(path.join(dir, 'scheduler-events.jsonl'), 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l) as { type: string; wave?: number; uniqueCode?: string });
  // 边界负例：第 1 波在 t=55m 结束，剩余窗口放不下 30m+5m 准备+2m 收尾（55+5+30=90>88）
  const dirNo = await mkdtemp(path.join(os.tmpdir(), 'zp-c1-no-'));
  const tcpNo = await startLoopbackTcp();
  try {
    const sim = makeSimPlatform([{ code: 'c-1' }], tcpNo.addr);
    let clock = 1_000_000; const t0 = clock;
    const summary = await runTsecBenchmark(baseConfig(dirNo, {
      slots: 1, perTaskMinutes: 30, maxAttempts: 2, windowMinutes: 90, closeReserveMinutes: 2, prepareReserveMinutes: 5, only: ['c-1'],
    }), {
      listClient: sim.listClient, createPlatformClient: sim.createPlatformClient,
      now: () => clock, sleep: async (ms: number) => { clock += ms; await new Promise((r) => setTimeout(r, 0)); },
      executor: async () => { clock = t0 + 55 * 60_000; return { exitCode: 0, timedOut: false, durationMs: 55 * 60_000 }; },
    });
    const ev = await readEvents(dirNo);
    assert.equal(ev.filter((e) => e.type === 'wave_enqueue').length, 0, '第 2 波放不下时绝不得写 wave_enqueue 假事件');
    assert.equal(summary.totals.attemptsTotal, 1);
    assert.equal(summary.challenges['c-1'].attemptsUsed, 1);
    assert.equal(summary.stoppedReason, 'window_reached', '有未完成重试但因窗口放不下未跑时如实记 window_reached');
    assert.deepEqual(summary.windowSkippedRetryCodes, ['c-1']);
  } finally { await tcpNo.close(); await rm(dirNo, { recursive: true, force: true }); }

  // 边界正例（含收尾轮询余量）：第 1 波在 t=52m 结束放得下（52+5+30=87<=88；精确 53m 边界由纯函数单测锁定）→ 第 2 波正常入队并派发
  const dirOk = await mkdtemp(path.join(os.tmpdir(), 'zp-c1-ok-'));
  const tcpOk = await startLoopbackTcp();
  try {
    const sim = makeSimPlatform([{ code: 'c-2' }], tcpOk.addr);
    let clock = 2_000_000; const t0 = clock;
    const summary = await runTsecBenchmark(baseConfig(dirOk, {
      slots: 1, perTaskMinutes: 30, maxAttempts: 2, windowMinutes: 90, closeReserveMinutes: 2, prepareReserveMinutes: 5, only: ['c-2'],
    }), {
      listClient: sim.listClient, createPlatformClient: sim.createPlatformClient,
      now: () => clock, sleep: async (ms: number) => { clock += ms; await new Promise((r) => setTimeout(r, 0)); },
      executor: async (input) => {
        if (input.attempt === 1) { clock = t0 + 52 * 60_000; return { exitCode: 0, timedOut: false, durationMs: 52 * 60_000 }; }
        clock += 60_000;
        await postSubmit(input.submitUrl, input.submitToken, 'F_c-2_1');
        return { exitCode: 0, timedOut: false, durationMs: 60_000 };
      },
    });
    const ev = await readEvents(dirOk);
    assert.equal(ev.filter((e) => e.type === 'wave_enqueue').length, 1, '52m 能容纳时必须正常生成第 2 波');
    assert.equal(summary.totals.attemptsTotal, 2);
    assert.equal(summary.challenges['c-2'].solvedByThisRun, true);
    assert.deepEqual(summary.windowSkippedRetryCodes ?? [], []);
  } finally { await tcpOk.close(); await rm(dirOk, { recursive: true, force: true }); }

  // 多 flag 45m 波次边界：45m 预算在第 1 波 t=38m 结束可容纳（38+5+45=88），t=39m 不可
  const dirMf = await mkdtemp(path.join(os.tmpdir(), 'zp-c1-mf-'));
  const tcpMf = await startLoopbackTcp();
  try {
    const sim = makeSimPlatform([{ code: 'mf-1', flags: ['F_mf_1', 'F_mf_2'] }], tcpMf.addr);
    let clock = 3_000_000; const t0 = clock;
    const summary = await runTsecBenchmark(baseConfig(dirMf, {
      slots: 1, perTaskMinutes: 30, multiFlagBudgetMultiplier: 1.5, maxAttempts: 2,
      windowMinutes: 90, closeReserveMinutes: 2, prepareReserveMinutes: 5, only: ['mf-1'],
    }), {
      listClient: sim.listClient, createPlatformClient: sim.createPlatformClient,
      now: () => clock, sleep: async (ms: number) => { clock += ms; await new Promise((r) => setTimeout(r, 0)); },
      executor: async () => { clock = t0 + 39 * 60_000; return { exitCode: 0, timedOut: false, durationMs: 39 * 60_000 }; },
    });
    const ev = await readEvents(dirMf);
    assert.equal(ev.filter((e) => e.type === 'wave_enqueue').length, 0, '39m 结束时不容得下 45m 重试（39+5+45=89>88），不得按 30m 误判放行');
    assert.deepEqual(summary.windowSkippedRetryCodes, ['mf-1']);
  } finally { await tcpMf.close(); await rm(dirMf, { recursive: true, force: true }); }
});

test('C-2/C-3 增量基线与 terminationReason 落盘：list 与 start 间账本变化不混算，诚实结束与基础设施失败可区分', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'zp-c23-'));
  const tcp = await startLoopbackTcp();
  try {
    const sim = makeSimPlatform([
      { code: 'm-01', flags: ['F_m01_a', 'F_m01_b'] },
      { code: 'u-01' },
      { code: 'i-01' },
    ], tcp.addr);
    // 包装平台客户端：m-01 在 start 后外部已提交了 1 个 flag（模拟 list→start 间账本变动或已有部分进度）；i-01 start 返回空地址模拟 infra_failed
    const wrapClient = (boundCode: string): PlatformClientLike => {
      const base = sim.createPlatformClient(boundCode);
      return {
        ...base,
        start: async (code?: string) => {
          const c = code || boundCode;
          if (c === 'i-01') { sim.map.get(c)!.running = true; return { uniqueCode: c, status: 'running', containerAddr: [], flagCount: 1, attachments: [], success: true, httpStatus: 200 }; }
          const r = await base.start(code);
          if (c === 'm-01' && sim.map.get(c)!.accepted.size === 0) {
            sim.map.get(c)!.accepted.add('F_m01_a');
            sim.map.get(c)!.info.correctFlagCount = 1;
          }
          return r;
        },
        getChallenge: async (code?: string) => {
          const c = code || boundCode;
          const s = sim.map.get(c)!;
          return { ...s.info, containerAddr: c === 'i-01' ? [] : [...s.info.containerAddr], containerStatus: s.running ? 'available' : s.info.containerStatus };
        },
      };
    };
    const summary = await runTsecBenchmark(baseConfig(dir, {
      slots: 3, maxAttempts: 1, perTaskMinutes: 0.05, prepareReserveMinutes: 0,
      only: ['m-01', 'u-01', 'i-01'],
    }), {
      listClient: sim.listClient, createPlatformClient: wrapClient,
      executor: async (input) => {
        if (input.uniqueCode === 'm-01') { await postSubmit(input.submitUrl, input.submitToken, 'F_m01_b'); return { exitCode: 0, timedOut: false, durationMs: 5 }; }
        return { exitCode: 0, timedOut: false, durationMs: 5 };
      },
    });
    const mAtt = summary.attempts.find((a) => a.uniqueCode === 'm-01')!;
    assert.equal(mAtt.initialCorrect, 1, 'm-01 attempt 的 initialCorrect 来自 start 后账本');
    assert.equal(mAtt.finalCorrect, 2);
    assert.equal(mAtt.gainedCorrect, 1);
    assert.equal(mAtt.terminationReason, 'goal_done');
    assert.equal(summary.challenges['m-01'].initialCorrectAtList, 0, '额外记录拉题单时快照');
    assert.equal(summary.challenges['m-01'].initialCorrectAtFirstStart, 1, 'initialCorrectAtFirstStart 必须取首次 start 后真实账本而非 list 快照');
    assert.equal(summary.totals.gainedFlagsTotal, 1, '整轮真实新增只算 start 后基线之上的 1 个，不把 list 后外部提交的 1 个冒领');
    const uAtt = summary.attempts.find((a) => a.uniqueCode === 'u-01')!;
    assert.equal(uAtt.status, 'completed');
    assert.equal(uAtt.goalReached, false);
    assert.equal(uAtt.terminationReason, 'agent_finished_unsolved', 'status=completed 但未达标时必须显式标 agent_finished_unsolved');
    const iAtt = summary.attempts.find((a) => a.uniqueCode === 'i-01')!;
    assert.equal(iAtt.status, 'infra_failed');
    assert.equal(iAtt.terminationReason, 'infra_failed');

    for (const [code, expectedTr] of [['m-01', 'goal_done'], ['u-01', 'agent_finished_unsolved'], ['i-01', 'infra_failed']] as const) {
      const diskSum = JSON.parse(await readFile(path.join(dir, code, 'attempt-1', 'attempt-summary.json'), 'utf8')) as { terminationReason?: string };
      assert.equal(diskSum.terminationReason, expectedTr);
      if (expectedTr !== 'infra_failed') {
        const man = JSON.parse(await readFile(path.join(dir, code, 'attempt-1', 'run-manifest.json'), 'utf8')) as { terminationReason?: string };
        assert.equal(man.terminationReason, expectedTr, 'manifest 同步记录 terminationReason');
      }
    }
    assert.equal(summary.totals.fullySolvedThisRunCount, 1, '只有 m-01 平台确认完成，u-01 的 completed 不计入');
  } finally { await tcp.close(); await rm(dir, { recursive: true, force: true }); }
});

test('执行后端环境边界纯函数：即使 process.env 被污染，hosted 子进程 env 与 local 容器参数也不含平台 token/baseURL', () => {
  const prevTok = process.env.BENCHMARK_TOKEN; const prevBase = process.env.BENCHMARK_BASE_URL; const prevJava = process.env.JAVA_HOME;
  process.env.BENCHMARK_TOKEN = SIM_TOK;
  process.env.BENCHMARK_BASE_URL = 'http://platform.internal-secret:8888';
  process.env.JAVA_HOME = '/opt/tools/jdk8';
  try {
    const baseInput = {
      runId: 'r', uniqueCode: 'u', attempt: 1, slotIndex: 1, workspaceDir: '/tmp/w', dshHome: '/tmp/d', taskRunDir: '/tmp/r',
      brief: 'goal: x', submitUrl: 'http://127.0.0.1:12345/submit', submitToken: 'gate-tok', maxMs: 60000,
      modelBaseUrl: 'https://api.deepseek.com/anthropic', modelApiKey: 'model-k', modelProvider: 'deepseek-official', modelId: 'deepseek-flash', modelReasoning: 'high',
      capabilities: { fsPrimitives: true, recall: true }, runMode: 'hosted' as const, targetEndpoints: ['10.1.1.1:80'],
    };
    const henv = buildHostedChildEnv(baseInput);
    assert.equal('BENCHMARK_TOKEN' in henv, false);
    assert.equal('BENCHMARK_BASE_URL' in henv, false);
    assert.equal(JSON.stringify(henv).includes(SIM_TOK), false);
    assert.equal(henv.ZP_RUN_MODE, 'hosted');
    assert.equal(henv.JAVA_HOME, '/opt/tools/jdk8', 'hosted 子进程应显式继承可读 JAVA_HOME');

    const lplan = buildLocalDockerPlan({ ...baseInput, runMode: 'local', slotNetwork: { slotId: 's1', containerIp: '172.32.0.21', submitPort: 23456 } }, 'zp-test-c1', {
      baseUrl: 'https://api.deepseek.com/anthropic', host: 'api.deepseek.com', port: 443, addresses: ['1.2.3.4'],
    });
    const dstr = lplan.dockerArgs.join(' ');
    assert.equal(dstr.includes('BENCHMARK_TOKEN'), false);
    assert.equal(dstr.includes('BENCHMARK_BASE_URL'), false);
    assert.equal(dstr.includes(SIM_TOK), false);
    assert.ok(lplan.dockerArgs.includes('172.32.0.21'));
    assert.ok(lplan.allowEndpoints.includes('10.1.1.1:80') && lplan.allowEndpoints.includes('1.2.3.4:443'));
  } finally {
    if (prevTok === undefined) delete process.env.BENCHMARK_TOKEN; else process.env.BENCHMARK_TOKEN = prevTok;
    if (prevBase === undefined) delete process.env.BENCHMARK_BASE_URL; else process.env.BENCHMARK_BASE_URL = prevBase;
    if (prevJava === undefined) delete process.env.JAVA_HOME; else process.env.JAVA_HOME = prevJava;
  }
});

test('runner 题单失败分类与退出码：网络错误→platform_unreachable(3)，401→auth_fail_closed(2)', async () => {
  const dir1 = await mkdtemp(path.join(os.tmpdir(), 'zp-tsec-list-net-'));
  const dir2 = await mkdtemp(path.join(os.tmpdir(), 'zp-tsec-list-401-'));
  try {
    const dummyExecutor: ExecutorFn = async () => ({ exitCode: 0, timedOut: false, durationMs: 1 });
    const netErr = Object.assign(new Error('ECONNRESET'), { code: 'ECONNRESET' });
    const s1 = await runTsecBenchmark(baseConfig(dir1), {
      listClient: { listChallenges: async () => { throw netErr; } },
      createPlatformClient: () => { throw new Error('should not create client after list failure'); },
      executor: dummyExecutor, sleep: async () => undefined,
    });
    assert.equal(s1.stoppedReason, 'platform_unreachable', '非鉴权网络失败不得标成 auth_fail_closed');
    assert.equal(schedulerExitCode(s1.stoppedReason), 3);
    assert.match(String((s1 as { fatalError?: string }).fatalError ?? ''), /listChallenges_failed/);
    assert.equal(s1.attempts.length, 0);

    const authErr = Object.assign(new Error('401 unauthorized'), { httpStatus: 401 });
    const s2 = await runTsecBenchmark(baseConfig(dir2), {
      listClient: { listChallenges: async () => { throw authErr; } },
      createPlatformClient: () => { throw new Error('should not create client after auth failure'); },
      executor: dummyExecutor, sleep: async () => undefined,
    });
    assert.equal(s2.stoppedReason, 'auth_fail_closed');
    assert.equal(schedulerExitCode(s2.stoppedReason), 2);
  } finally {
    await rm(dir1, { recursive: true, force: true });
    await rm(dir2, { recursive: true, force: true });
  }
});
