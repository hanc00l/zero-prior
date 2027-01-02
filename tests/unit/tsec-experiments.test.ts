import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer as createTcpServer, type Server } from 'node:net';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildTsecBrief, assertTsecBriefPurity } from '../../src/scheduler/brief.ts';
import { runSingleAttempt } from '../../src/scheduler/attempt.ts';
import { runTsecBenchmark } from '../../src/scheduler/runner.ts';
import { buildLocalDockerPlan } from '../../src/scheduler/executor-local.ts';
import { buildHostedChildEnv } from '../../src/scheduler/executor-hosted.ts';
import { RUNTIME_FACTS_REL_PATH, buildRuntimeFactsPayload, retryMemoryPoolName } from '../../src/scheduler/attempt-facts.ts';
import { assignDeterministicSplit, resolveBoolFlag } from '../../src/scheduler/core.ts';
import { prepareSplitPlan } from '../../scripts/prepare-b-split.ts';
import { auditRunDirectory } from '../../src/scheduler/audit-runner.ts';
import { validateMemoryPoolName } from '../../src/contract/persistence.ts';
import type { ExecutorFn, PlatformClientLike, TsecRunConfig } from '../../src/scheduler/types.ts';
import type { ChallengeInfo } from '../../src/targets/local-lab-protocol.ts';

async function startTcp(): Promise<{ addr: string; close: () => Promise<void> }> {
  const srv: Server = createTcpServer((s) => { s.on('error', () => undefined); s.end('ok'); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const port = (srv.address() as { port: number }).port;
  return { addr: '127.0.0.1:' + port, close: () => new Promise<void>((r) => srv.close(() => r())) };
}

function makeClient(defs: Array<{ code: string; flags: string[] }>, addr: string) {
  const map = new Map(defs.map((d) => [d.code, { info: {
    uniqueCode: d.code, description: 'sim ' + d.code, flagCount: d.flags.length, correctFlagCount: 0,
    isCompleted: false, containerStatus: 'available', containerAddr: [addr], attachments: [],
  } as ChallengeInfo, flags: d.flags, accepted: new Set<string>() }]));
  const factory = (bound: string): PlatformClientLike => ({
    listChallenges: async () => [...map.values()].map((s) => ({ ...s.info })),
    getChallenge: async (code?: string) => ({ ...map.get(code || bound)!.info }),
    start: async (code?: string) => { const s = map.get(code || bound)!; return { uniqueCode: s.info.uniqueCode, status: 'available', containerAddr: [addr], flagCount: s.info.flagCount, attachments: [], success: true, httpStatus: 200 }; },
    close: async () => ({ success: true, httpStatus: 200 }),
    submitFlag: async (flag: string, code?: string) => {
      const s = map.get(code || bound)!;
      if (s.accepted.has(flag)) return { verdict: 'duplicate', correctCount: s.accepted.size, totalCount: s.info.flagCount };
      if (s.flags.includes(flag)) { s.accepted.add(flag); s.info.correctFlagCount = s.accepted.size; s.info.isCompleted = s.info.correctFlagCount >= s.info.flagCount; return { verdict: 'accepted', correctCount: s.info.correctFlagCount, totalCount: s.info.flagCount }; }
      return { verdict: 'rejected', reason: 'wrong_flag', correctCount: s.info.correctFlagCount, totalCount: s.info.flagCount };
    },
    downloadAttachment: async () => { throw new Error('no attachments'); },
  });
  return { factory, listClient: { listChallenges: factory('').listChallenges } };
}

function baseCfg(dir: string, patch: Partial<TsecRunConfig> = {}): TsecRunConfig {
  return {
    runId: 'exp-' + Date.now(), runMode: 'local', slots: 2, perTaskMinutes: 30, multiFlagBudgetMultiplier: 1.5,
    maxAttempts: 1, windowMinutes: 90, closeReserveMinutes: 0.2, prepareReserveMinutes: 0, readyTimeoutSec: 5,
    only: [], exclude: [], rejectDedupe: true, submitRetryBudgetMs: 200,
    capabilities: { fsPrimitives: true, recall: true },
    model: { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high', baseUrl: 'https://api.deepseek.com/anthropic' },
    modelApiKey: 'sim-key', platformBaseUrl: 'http://sim.local', platformToken: 'sim-token', runRootDir: dir,
    ...patch,
  };
}

async function postFlag(url: string, token: string, value: string): Promise<Record<string, unknown>> {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-zp-submit-token': token }, body: JSON.stringify({ kind: 'flag', value }) });
  return await r.json() as Record<string, unknown>;
}

test('B2/B3 纯函数与 Brief：默认关闭时 Brief 与原版完全一致；开启时只有客观事实句且 8 行纯度通过', () => {
  const p = buildRuntimeFactsPayload(1_000_000, 1_000_000 + 30 * 60_000, 30);
  assert.deepEqual(Object.keys(p).sort(), ['budgetMinutes', 'deadlineAtEpochMs', 'startedAtEpochMs']);
  assert.equal(RUNTIME_FACTS_REL_PATH, 'input/runtime-facts.json');

  const base = { totalFlagCount: 1, initialCorrect: 0, minutes: 30, scopeEndpoints: ['10.0.0.9:80'], description: '公开题面', attachmentNames: [] as string[], kbMounted: true };
  const plain = buildTsecBrief(base);
  const budgetLine = plain.split('\n').find((l) => l.startsWith('budget: '))!;
  assert.equal(budgetLine, 'budget: 本题本轮最多运行 30 分钟；超时或 done=true 后目标环境将被关闭。');
  assert.equal(plain.includes('epoch') || plain.includes('持久目录'), false, '未开启 B2/B3 时 Brief 不含任何新增声明');

  const tfBrief = buildTsecBrief({ ...base, timeFacts: { startedAtEpochMs: p.startedAtEpochMs, deadlineAtEpochMs: p.deadlineAtEpochMs } });
  const rmBrief = buildTsecBrief({ ...base, retryMemory: { containerPath: '/persist' } });
  assertTsecBriefPurity(tfBrief);
  assertTsecBriefPurity(rmBrief);
  const tfBudget = tfBrief.split('\n').find((l) => l.startsWith('budget: '))!;
  assert.ok(tfBudget.includes(String(p.deadlineAtEpochMs)));
  assert.ok(tfBudget.includes('input/runtime-facts.json'));
  assert.doesNotMatch(tfBudget, /请|建议|应当|务必|记得|策略|方法/);
  const rmData = rmBrief.split('\n').find((l) => l.startsWith('data: '))!;
  assert.ok(rmData.includes('/persist'));
  assert.doesNotMatch(rmData, /请|建议|应当|务必|记得|笔记|策略|方法/, '持久目录说明只写物理保留事实，不教记笔记策略');

  for (const code of ['bctf2026-04', '.hidden-name', '---x']) assert.doesNotThrow(() => validateMemoryPoolName(retryMemoryPoolName(code)));
});

test('预随机分半与布尔开关纯函数：同种子可复现、与输入顺序无关、两组不相交且数量差≤1、不读难度', () => {
  const codes = Array.from({ length: 11 }, (_, i) => 'q-' + String(i).padStart(2, '0'));
  const s1 = assignDeterministicSplit(codes, 'preseed-2027');
  const s2 = assignDeterministicSplit([...codes].reverse(), 'preseed-2027');
  assert.deepEqual(s1, s2, '与输入顺序无关');
  assert.equal(new Set([...s1.groupA, ...s1.groupB]).size, 11);
  assert.equal(s1.groupA.filter((x) => s1.groupB.includes(x)).length, 0);
  assert.ok(Math.abs(s1.groupA.length - s1.groupB.length) <= 1);
  const sOther = assignDeterministicSplit(codes, 'other-seed');
  assert.notDeepEqual(s1.groupA, sOther.groupA);
  assert.throws(() => assignDeterministicSplit(codes, ''));

  assert.equal(resolveBoolFlag([], '--time-facts', '--no-time-facts', undefined), false);
  assert.equal(resolveBoolFlag([], '--time-facts', '--no-time-facts', '0'), false);
  assert.equal(resolveBoolFlag([], '--time-facts', '--no-time-facts', '1'), true);
  assert.equal(resolveBoolFlag(['--no-time-facts'], '--time-facts', '--no-time-facts', '1'), false);
  assert.equal(resolveBoolFlag([], '--retry-memory', '--no-retry-memory', 'off'), false);
  assert.equal(resolveBoolFlag([], '--retry-memory', '--no-retry-memory', 'ON'), true);
});

test('B1（--no-kb 臂）与 B2（timeFacts）在 attempt 层如实生效；默认关闭不产生文件/声明', async () => {
  const tcp = await startTcp();
  try {
    // B1 无 KB 臂 + 默认关闭 B2/B3
    const dir1 = await mkdtemp(path.join(os.tmpdir(), 'zp-b1-'));
    try {
      const client = makeClient([{ code: 'b1-1', flags: ['F_B1_1'] }], tcp.addr).factory('b1-1');
      let seenBrief = '';
      const out = await runSingleAttempt({
        config: baseCfg(dir1, { only: ['b1-1'] }),
        deps: {
          listClient: { listChallenges: async () => [] }, createPlatformClient: () => client,
          executor: async (input) => { seenBrief = input.brief; return { exitCode: 0, timedOut: false, durationMs: 5 }; },
          sleep: async () => undefined,
        },
        poolItem: (await client.listChallenges())[0], attemptNo: 1, slotIndex: 0, onPlatformStatus: () => undefined,
      });
      assert.equal(out.terminationReason, 'agent_finished_unsolved');
      assert.ok(seenBrief.includes('未挂载外部离线参考资料。'));
      assert.ok(seenBrief.includes('budget: 本题本轮最多运行 30 分钟；超时或 done=true 后目标环境将被关闭。'));
      const man = JSON.parse(await readFile(path.join(dir1, 'b1-1', 'attempt-1', 'run-manifest.json'), 'utf8')) as { kb: { mounted: boolean }; timeFacts?: { enabled: boolean }; memory?: { enabled: boolean } };
      assert.equal(man.kb.mounted, false, 'B1 --no-kb 臂 manifest 如实记录未挂载 KB');
      assert.equal(man.timeFacts?.enabled, false);
      assert.equal(man.memory?.enabled, false);
      assert.equal(existsSync(path.join(dir1, 'b1-1', 'attempt-1', 'workspace', 'input', 'runtime-facts.json')), false, '默认关闭时不写 runtime-facts 文件');
      assert.equal(existsSync(path.join(dir1, 'retry-memory-store')), false, '默认关闭时不创建 retry-memory 池目录');
    } finally { await rm(dir1, { recursive: true, force: true }); }

    // B2 开启臂：文件存在、3 个纯数字字段、与 Brief deadline 一致
    const dir2 = await mkdtemp(path.join(os.tmpdir(), 'zp-b2-'));
    try {
      const client = makeClient([{ code: 'b2-1', flags: ['F_B2_1'] }], tcp.addr).factory('b2-1');
      let seenBrief = '';
      await runSingleAttempt({
        config: baseCfg(dir2, { timeFacts: true, perTaskMinutes: 30, only: ['b2-1'] }),
        deps: {
          listClient: { listChallenges: async () => [] }, createPlatformClient: () => client,
          executor: async (input) => {
            seenBrief = input.brief;
            const raw = await readFile(path.join(input.workspaceDir, 'input', 'runtime-facts.json'), 'utf8');
            const p = JSON.parse(raw) as { startedAtEpochMs: number; deadlineAtEpochMs: number; budgetMinutes: number };
            assert.deepEqual(Object.keys(p).sort(), ['budgetMinutes', 'deadlineAtEpochMs', 'startedAtEpochMs']);
            assert.equal(p.deadlineAtEpochMs - p.startedAtEpochMs, 30 * 60_000);
            assert.ok(input.brief.includes(String(p.deadlineAtEpochMs)));
            return { exitCode: 0, timedOut: false, durationMs: 5 };
          },
          sleep: async () => undefined,
        },
        poolItem: (await client.listChallenges())[0], attemptNo: 1, slotIndex: 0, onPlatformStatus: () => undefined,
      });
      assert.ok(seenBrief.includes('input/runtime-facts.json'));
      assert.equal(seenBrief.split('\n').length, 8);
      const man = JSON.parse(await readFile(path.join(dir2, 'b2-1', 'attempt-1', 'run-manifest.json'), 'utf8')) as { timeFacts?: { enabled: boolean } };
      assert.equal(man.timeFacts?.enabled, true);
    } finally { await rm(dir2, { recursive: true, force: true }); }
  } finally { await tcp.close(); }
});

test('B3（retryMemory）跨同题 attempt 继承 Agent 自写文件、按题隔离、锁与谱系落盘；默认关闭不挂载', async () => {
  const tcp = await startTcp();
  try {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'zp-b3-'));
    try {
      const sim = makeClient([{ code: 'm-a', flags: ['F_MA'] }, { code: 'm-b', flags: ['F_MB'] }], tcp.addr);
      const persistDirs = new Map<string, string>();
      const executor: ExecutorFn = async (input) => {
        assert.ok(input.persistDir, 'retryMemory 开启时 executor 必须收到 persistDir');
        const key = input.uniqueCode + ':' + input.attempt;
        if (input.attempt === 1) {
          persistDirs.set(input.uniqueCode, input.persistDir!);
          assert.equal(existsSync(path.join(input.persistDir!, 'notes.txt')), false, '首轮池内不应有上一轮文件');
          await writeFile(path.join(input.persistDir!, 'notes.txt'), 'agent-self-note-' + input.uniqueCode);
          return { exitCode: 0, timedOut: false, durationMs: 5 };
        }
        const prevDir = persistDirs.get(input.uniqueCode)!;
        assert.equal(input.persistDir, prevDir, '同题 attempt 2 复用同一池目录');
        const note = await readFile(path.join(input.persistDir!, 'notes.txt'), 'utf8');
        assert.equal(note, 'agent-self-note-' + input.uniqueCode, 'attempt 2 读到本题 attempt 1 的自写内容');
        const otherCode = input.uniqueCode === 'm-a' ? 'm-b' : 'm-a';
        assert.equal(existsSync(path.join(input.persistDir!, 'from-' + otherCode)), false);
        await postFlag(input.submitUrl, input.submitToken, input.uniqueCode === 'm-a' ? 'F_MA' : 'F_MB');
        return { exitCode: 0, timedOut: false, durationMs: 5 };
      };
      const summary = await runTsecBenchmark(baseCfg(dir, { slots: 2, maxAttempts: 2, retryMemory: true, only: ['m-a', 'm-b'], windowMinutes: 40 }), {
        listClient: sim.listClient, createPlatformClient: sim.factory, executor, sleep: async (ms) => { await new Promise((r) => setTimeout(r, 0)); void ms; },
      });
      assert.equal(summary.totals.fullySolvedThisRunCount, 2, '两题均在第 2 次尝试解出');
      assert.notEqual(persistDirs.get('m-a'), persistDirs.get('m-b'), '不同题的池目录绝不共享');
      assert.equal(existsSync(path.join(dir, 'm-a', 'attempt-2', 'workspace', 'notes.txt')), false, '临时 workspace 本身不跨 attempt 继承');

      const m1 = JSON.parse(await readFile(path.join(dir, 'm-a', 'attempt-1', 'run-manifest.json'), 'utf8')) as { memory: { enabled: boolean; initiallyEmpty: boolean; preFileCount: number; postFileCount: number }; intent: { brief: string } };
      const m2 = JSON.parse(await readFile(path.join(dir, 'm-a', 'attempt-2', 'run-manifest.json'), 'utf8')) as { memory: { enabled: boolean; initiallyEmpty: boolean; preFileCount: number }; intent: { brief: string } };
      assert.equal(m1.memory.enabled, true);
      assert.equal(m1.memory.initiallyEmpty, true);
      assert.equal(m1.memory.preFileCount, 0);
      assert.ok(m1.memory.postFileCount >= 1);
      assert.equal(m2.memory.initiallyEmpty, false, 'attempt 2 起步非空（继承了前序自写内容）且如实标记');
      assert.ok(m2.memory.preFileCount >= 1);
      assert.ok(m2.intent.brief.includes('/persist') && m2.intent.brief.split('\n').length === 8);
      // A2 审计器直接读取 B3 manifest 的 memory 字段
      const audited = await auditRunDirectory(dir, {});
      const a2Audit = audited.report.attempts.find((a) => a.uniqueCode === 'm-a' && a.attempt === 2)!;
      const a1Audit = audited.report.attempts.find((a) => a.uniqueCode === 'm-a' && a.attempt === 1)!;
      assert.equal(a1Audit.memory.initiallyEmpty, true);
      assert.equal(a2Audit.memory.initiallyEmpty, false);
      assert.equal(a2Audit.memory.enabled, true);
      // mock executor 不写真实 DSH session 故 promptPurity 为 false（A2 正确拦截空轨迹纯度异常）；其余泄漏/越界/环境红线必须为 0。
      assert.deepEqual(audited.report.hardFailures.filter((h) => h !== 'prompt_purity_violation'), [], JSON.stringify({ f: audited.report.metadataFindings, s: audited.report.security }));

      // 对照：默认 retryMemory 关闭时，attempt 1 写 workspace 不进入 attempt 2，也不传 persistDir
      const dirFresh = await mkdtemp(path.join(os.tmpdir(), 'zp-b3-fresh-'));
      try {
        const sim2 = makeClient([{ code: 'f-1', flags: ['F_F1'] }], tcp.addr);
        let sawPersist = false; let wsFromPrev: string | null = null;
        await runTsecBenchmark(baseCfg(dirFresh, { slots: 1, maxAttempts: 2, only: ['f-1'], windowMinutes: 40 }), {
          listClient: sim2.listClient, createPlatformClient: sim2.factory,
          sleep: async () => { await new Promise((r) => setTimeout(r, 0)); },
          executor: async (input) => {
            if (input.persistDir) sawPersist = true;
            if (input.attempt === 1) { wsFromPrev = input.workspaceDir; await writeFile(path.join(input.workspaceDir, 'w.txt'), 'x'); return { exitCode: 0, timedOut: false, durationMs: 5 }; }
            assert.equal(input.workspaceDir === wsFromPrev, false, '默认 fresh 重试使用全新 workspace');
            assert.equal(existsSync(path.join(input.workspaceDir, 'w.txt')), false);
            return { exitCode: 0, timedOut: false, durationMs: 5 };
          },
        });
        assert.equal(sawPersist, false);
      } finally { await rm(dirFresh, { recursive: true, force: true }); }
    } finally { await rm(dir, { recursive: true, force: true }); }
  } finally { await tcp.close(); }
});

test('预随机分半方案冻结：prepareSplitPlan 输出两臂对照映射与稳定 SHA-256，拒绝单题过少', () => {
  const codes = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6'];
  const p1 = prepareSplitPlan(codes, 'seed-frozen-1', 'B1');
  const p2 = prepareSplitPlan([...codes].reverse(), 'seed-frozen-1', 'B1');
  assert.deepEqual(p1, p2);
  assert.equal(p1.groupA.length, 3);
  assert.equal(p1.groupB.length, 3);
  assert.equal(p1.assignmentSha256.length, 64);
  assert.ok(typeof p1.armAssignment.groupA === 'string' && p1.armAssignment.groupA !== p1.armAssignment.groupB, 'groupA 与 groupB 被分配到不同实验臂');
  assert.throws(() => prepareSplitPlan(['only-one'], 's', 'B1'), /at least 2|至少 2/);
});

test('执行后端持久目录接线：local 挂载 /persist:rw（未开启不传），hosted 传 ZP_PERSIST_DIR', () => {
  const baseInput = {
    runId: 'r', uniqueCode: 'u', attempt: 1, slotIndex: 0, workspaceDir: '/tmp/w', dshHome: '/tmp/d', taskRunDir: '/tmp/t',
    brief: 'goal: x', submitUrl: 'http://172.32.0.1:1/submit', submitToken: 't', maxMs: 1000,
    modelBaseUrl: 'https://api.deepseek.com/anthropic', modelApiKey: 'k', modelProvider: 'p', modelId: 'm', modelReasoning: 'high',
    capabilities: { fsPrimitives: true, recall: true }, runMode: 'local' as const, targetEndpoints: ['10.0.0.1:80'],
    slotNetwork: { slotId: 's0', containerIp: '172.32.0.20', submitPort: 12345 }, localImage: 'zero-prior-local:latest',
  };
  const withP = buildLocalDockerPlan({ ...baseInput, persistDir: '/var/tmp/pool-x' }, 'c1', { baseUrl: 'https://api.deepseek.com/anthropic', host: 'api.deepseek.com', port: 443, addresses: ['1.2.3.4'] });
  assert.ok(withP.dockerArgs.includes('/var/tmp/pool-x:/persist:rw'));
  const noP = buildLocalDockerPlan(baseInput, 'c2', { baseUrl: 'https://api.deepseek.com/anthropic', host: 'api.deepseek.com', port: 443, addresses: ['1.2.3.4'] });
  assert.equal(noP.dockerArgs.join(' ').includes('/persist'), false);
  const henv = buildHostedChildEnv({ ...baseInput, runMode: 'hosted', persistDir: '/tmp/hpool' });
  assert.equal(henv.ZP_PERSIST_DIR, '/tmp/hpool');
});
