import test from 'node:test';
import assert from 'node:assert/strict';
import { TSEC_POLICY_DEFAULTS, taskBudgetMinutes, resolvePolicyFromEnv, pickNextDispatchableIndex, canFitBudgetInWindow } from '../../src/scheduler/policy.ts';
import { parseCodeList, filterChallengeCodes, validateRunConfig } from '../../src/scheduler/core.ts';
import { buildLocalDockerPlan } from '../../src/scheduler/executor-local.ts';

test('策略常量默认值：3 槽位 / 30 分钟 / 多 flag ×1.5 / 重试 1 次（最多 2 次尝试）/ 90 分钟总窗口（代码常量集中可改）', () => {
  assert.equal(TSEC_POLICY_DEFAULTS.slots, 3);
  assert.equal(TSEC_POLICY_DEFAULTS.perTaskMinutes, 30);
  assert.equal(TSEC_POLICY_DEFAULTS.multiFlagBudgetMultiplier, 1.5);
  assert.equal(TSEC_POLICY_DEFAULTS.maxAttempts, 2, '重试 1 次 = 首次 + 重试 1 次，共 2 次尝试');
  assert.equal(TSEC_POLICY_DEFAULTS.windowMinutes, 90);
  assert.equal(TSEC_POLICY_DEFAULTS.prepareReserveMinutes, 5, '开题准备预留默认 5 分钟，计入窗口容纳判断');
  const p = resolvePolicyFromEnv({});
  assert.equal(p.slots, 3);
  assert.equal(p.perTaskMinutes, 30);
  assert.equal(p.multiFlagBudgetMultiplier, 1.5);
  assert.equal(p.maxAttempts, 2);
  assert.equal(p.windowMinutes, 90);
  assert.equal(p.prepareReserveMinutes, 5);
});

test('canFitBudgetInWindow 与实际派发同一容纳谓词：30m 与多 flag 45m 边界一致', () => {
  const win = 90 * 60_000, closeRes = 2 * 60_000, prep = 5 * 60_000;
  assert.equal(canFitBudgetInWindow(30, 53 * 60_000, 0, win, closeRes, prep), true);
  assert.equal(canFitBudgetInWindow(30, 53.5 * 60_000, 0, win, closeRes, prep), false);
  assert.equal(canFitBudgetInWindow(45, 38 * 60_000, 0, win, closeRes, prep), true);
  assert.equal(canFitBudgetInWindow(45, 38.5 * 60_000, 0, win, closeRes, prep), false);
});

test('窗口容纳计入开题准备预留：预留内可容纳才开新题；env/CLI 可设 prepareReserveMinutes=0 关闭', () => {
  const win = 90 * 60_000, closeRes = 2 * 60_000, prep = 5 * 60_000;
  // 20m 题在 t=63m 时：63+20+5+2=90 恰好放下；t=63.5m 时放不下
  assert.equal(pickNextDispatchableIndex([20], 63 * 60_000, 0, win, closeRes, prep), 0);
  assert.equal(pickNextDispatchableIndex([20], 63.5 * 60_000, 0, win, closeRes, prep), -1);
  // 不传 prepareReserveMs 保持向后兼容（不计准备预留）
  assert.equal(pickNextDispatchableIndex([20], 63.5 * 60_000, 0, win, closeRes), 0);
  // 30m 题需要 30+5+2=37m 剩余；t=53m 时（剩 37m）可放下，t=54m 时不可
  assert.equal(pickNextDispatchableIndex([30], 53 * 60_000, 0, win, closeRes, prep), 0);
  assert.equal(pickNextDispatchableIndex([30], 54 * 60_000, 0, win, closeRes, prep), -1);
  const envP = resolvePolicyFromEnv({ BENCHMARK_PREPARE_RESERVE_MINUTES: '0' });
  assert.equal(envP.prepareReserveMinutes, 0);
  assert.throws(() => resolvePolicyFromEnv({ BENCHMARK_PREPARE_RESERVE_MINUTES: '-1' }));
  assert.throws(() => resolvePolicyFromEnv({ BENCHMARK_PREPARE_RESERVE_MINUTES: '89', BENCHMARK_CLOSE_RESERVE_MINUTES: '2' }));
  const validBase = {
    runId: 'r', runMode: 'local' as const, slots: 3, perTaskMinutes: 20, maxAttempts: 1, windowMinutes: 90,
    closeReserveMinutes: 2, readyTimeoutSec: 90, only: [], exclude: [], rejectDedupe: true, submitRetryBudgetMs: 24_000,
    capabilities: { fsPrimitives: true, recall: true },
    model: { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high', baseUrl: 'https://api.deepseek.com/anthropic' },
    modelApiKey: 'k', platformBaseUrl: 'http://127.0.0.1:1', platformToken: 't', runRootDir: '/tmp/r',
  };
  assert.doesNotThrow(() => validateRunConfig({ ...validBase, prepareReserveMinutes: 5 }));
  assert.throws(() => validateRunConfig({ ...validBase, prepareReserveMinutes: -1 }));
  assert.throws(() => validateRunConfig({ ...validBase, prepareReserveMinutes: 88 }));
});

test('taskBudgetMinutes：单 flag 用基础分钟，多 flag（totalFlagCount>1）按倍率放大', () => {
  assert.equal(taskBudgetMinutes(20, 1, 1.5), 20);
  assert.equal(taskBudgetMinutes(20, 3, 1.5), 30);
  assert.equal(taskBudgetMinutes(20, 0, 1.5), 20);
  assert.equal(taskBudgetMinutes(10, 2, 2), 20, '测试时自定义倍率同样生效');
});

test('resolvePolicyFromEnv：环境变量测试覆盖常量，非法值与非正值 fail-fast 抛错；CLI/显式 override 优先于 env', () => {
  const p = resolvePolicyFromEnv({
    BENCHMARK_SLOTS: '4', BENCHMARK_PER_TASK_MINUTES: '12', BENCHMARK_MULTI_FLAG_MULTIPLIER: '2',
    BENCHMARK_MAX_ATTEMPTS: '2', BENCHMARK_WINDOW_MINUTES: '60', BENCHMARK_ONLY: 'a-01, b-02', BENCHMARK_EXCLUDE: 'b-02,c-03',
  });
  assert.equal(p.slots, 4);
  assert.equal(p.perTaskMinutes, 12);
  assert.equal(p.multiFlagBudgetMultiplier, 2);
  assert.equal(p.maxAttempts, 2);
  assert.equal(p.windowMinutes, 60);
  assert.deepEqual(p.only, ['a-01', 'b-02']);
  assert.deepEqual(p.exclude, ['b-02', 'c-03']);
  assert.deepEqual(filterChallengeCodes(['a-01', 'b-02', 'c-03'], p.only, p.exclude), ['a-01']);
  const o = resolvePolicyFromEnv({ BENCHMARK_SLOTS: '5' }, { slots: 2 });
  assert.equal(o.slots, 2, '显式覆盖优先级高于环境变量');
  assert.throws(() => resolvePolicyFromEnv({ BENCHMARK_SLOTS: '0' }));
  assert.throws(() => resolvePolicyFromEnv({ BENCHMARK_PER_TASK_MINUTES: 'abc' }));
  assert.throws(() => resolvePolicyFromEnv({ BENCHMARK_MULTI_FLAG_MULTIPLIER: '0' }));
});

test('切片格式对齐 mirrorStrike：逗号分隔去空格、空值不过滤、exclude 排除优先', () => {
  assert.deepEqual(parseCodeList(' a-01, b-02 , ,a-01'), ['a-01', 'b-02']);
  assert.deepEqual(parseCodeList(''), []);
  assert.deepEqual(filterChallengeCodes(['a-01', 'b-02'], ['a-01', 'b-02'], ['a-01']), ['b-02']);
});

test('pickNextDispatchableIndex：窗口内按本题真实预算判断可放入性，跳过放不下的题但不误开超窗口题，90m 硬截止后返回 -1', () => {
  const start = 0, win = 90 * 60_000, reserve = 2 * 60_000;
  const q = [30, 20, 20]; // 分钟预算队列：30m(多flag)、20m、20m
  // t=50m：50+30+2=82<=90 放得下第一题
  assert.equal(pickNextDispatchableIndex(q, 50 * 60_000, start, win, reserve), 0);
  // t=65m：第一题 30m 放不下（65+30+2=97>90），但第二题 20m 放得下（65+20+2=87<=90）-> 返回索引 1
  assert.equal(pickNextDispatchableIndex(q, 65 * 60_000, start, win, reserve), 1);
  // t=70m：20m 也放不下（70+20+2=92>90）-> 返回 -1
  assert.equal(pickNextDispatchableIndex(q, 70 * 60_000, start, win, reserve), -1);
  // t=90m 硬截止 -> -1
  assert.equal(pickNextDispatchableIndex(q, 90 * 60_000, start, win, reserve), -1);
});

test('local 自包含镜像模式：指定 localImage 时不挂载宿主 node/src/DSH，使用镜像内置运行时且 ZP_RUN_MODE=local 直连网关', () => {
  const plan = buildLocalDockerPlan({
    runId: 'r', uniqueCode: 'u', attempt: 1, slotIndex: 0, workspaceDir: '/tmp/w', dshHome: '/tmp/d', taskRunDir: '/tmp/t',
    brief: 'goal: x', submitUrl: 'http://172.32.0.1:12345/submit', submitToken: 'tok', maxMs: 1200000,
    modelBaseUrl: 'https://api.deepseek.com/anthropic', modelApiKey: 'local-key', modelProvider: 'deepseek-official', modelId: 'deepseek-flash', modelReasoning: 'high',
    capabilities: { fsPrimitives: true, recall: true }, runMode: 'local', targetEndpoints: ['10.1.1.1:80'],
    slotNetwork: { slotId: 's0', containerIp: '172.32.0.20', submitPort: 12345 },
    localImage: 'zero-prior-local:latest',
  }, 'zp-test-local', { baseUrl: 'https://api.deepseek.com/anthropic', host: 'api.deepseek.com', port: 443, addresses: ['1.2.3.4'] });
  const s = plan.dockerArgs.join(' ');
  assert.ok(plan.dockerArgs.includes('zero-prior-local:latest'));
  assert.equal(s.includes('/home/kali/.nvm'), false, '自包含镜像不挂载宿主 node/DSH 路径');
  assert.equal(s.includes(':/opt/zero-prior/src:ro'), false, '不挂载宿主 src');
  assert.equal(s.includes('ZP_RUN_MODE=local'), true);
  assert.equal(s.includes('DEEPSEEK_BASE_URL=https://api.deepseek.com/anthropic'), true, 'local 不改写模型网关');
  assert.ok(plan.dockerArgs.includes('--user'), '自包含 local 模式以宿主 uid 运行保证 session 可读写清理');
  assert.ok(s.includes('JAVA_HOME=/opt/tools/jdk8'), '自包含 local 模式设置对非 root 可读的 JAVA_HOME');
  assert.ok(plan.dockerArgs.some((a) => a.startsWith('PATH=/opt/node26/bin:/opt/tools/jdk8/bin:')), 'PATH 含可访问 JDK8 bin');
});
