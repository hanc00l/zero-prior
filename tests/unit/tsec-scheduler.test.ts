import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCodeList, filterChallengeCodes, selectInitialPool, shouldStopDispatch, canScheduleAnotherAttempt, computeGainedCorrect, assignSlotNetwork, validateRunConfig, schedulerExitCode, resolveTerminationReason } from '../../src/scheduler/core.ts';
import { buildTsecBrief, assertTsecBriefPurity, collectBriefForbiddenFieldValues } from '../../src/scheduler/brief.ts';
import type { ChallengeInfo } from '../../src/targets/local-lab-protocol.ts';
import type { TsecRunConfig } from '../../src/scheduler/types.ts';

function ch(code: string, opts: Partial<ChallengeInfo> = {}): ChallengeInfo {
  return { uniqueCode: code, description: 'desc-' + code, flagCount: 2, correctFlagCount: 0, isCompleted: false, containerStatus: 'available', containerAddr: [], attachments: [], ...opts };
}

test('parseCodeList 与 filterChallengeCodes：exclude 优先于 only，去重去空白', () => {
  assert.deepEqual(parseCodeList(' a-01, b-02\n a-01 , ,c-03 '), ['a-01', 'b-02', 'c-03']);
  assert.deepEqual(filterChallengeCodes(['a', 'b', 'c', 'd'], ['a', 'b', 'c'], ['b']), ['a', 'c']);
  assert.deepEqual(filterChallengeCodes(['a', 'b', 'c'], [], ['a']), ['b', 'c']);
  assert.deepEqual(filterChallengeCodes(['a', 'b', 'c']), ['a', 'b', 'c']);
});

test('selectInitialPool：跳过 isCompleted 或账本已满题、按 uniqueCode 字典序、绝不按 difficulty 排序或入池分层', () => {
  const list = [
    ch('b-02', { difficulty: 'easy' }),
    ch('a-01', { difficulty: 'hard' }),
    ch('c-03', { difficulty: 'medium', isCompleted: true }),
    ch('d-04', { difficulty: 'hard' }),
    ch('e-05', { isCompleted: false, flagCount: 2, correctFlagCount: 2 }),
    ch('f-06', { isCompleted: false, flagCount: 2, correctFlagCount: 1 }),
  ];
  const { pool, skippedCompleted } = selectInitialPool(list, [], []);
  assert.deepEqual(pool.map((x) => x.uniqueCode), ['a-01', 'b-02', 'd-04', 'f-06'], '字典序而非难度 easy 优先；部分完成未解题仍在池');
  assert.deepEqual(skippedCompleted.map((x) => x.uniqueCode), ['c-03', 'e-05']);
  const sliced = selectInitialPool(list, ['b-02', 'c-03'], ['b-02']);
  assert.deepEqual(sliced.pool, []);
  assert.equal(sliced.skippedCompleted.length, 1);
});

test('resolveTerminationReason 纯函数：区分平台达成、诚实放弃、超时、基础设施失败与异常', () => {
  assert.equal(resolveTerminationReason({ status: 'completed', goalReached: true }), 'goal_done');
  assert.equal(resolveTerminationReason({ status: 'already_satisfied', goalReached: true }), 'already_satisfied');
  assert.equal(resolveTerminationReason({ status: 'completed', goalReached: false }), 'agent_finished_unsolved');
  assert.equal(resolveTerminationReason({ status: 'timeout', goalReached: false }), 'budget_timeout');
  assert.equal(resolveTerminationReason({ status: 'infra_failed', goalReached: false }), 'infra_failed');
  assert.equal(resolveTerminationReason({ status: 'error', goalReached: false }), 'agent_error');
});

test('窗口熔断与重试预算纯函数 + computeGainedCorrect 增量归属', () => {
  const start = 1_000_000;
  const windowMs = 60 * 60_000; // 60m
  const reserveMs = 3 * 60_000;  // 3m
  const perTaskMs = 25 * 60_000; // 25m
  assert.equal(shouldStopDispatch(start + 56 * 60_000, start, windowMs, reserveMs), false);
  assert.equal(shouldStopDispatch(start + 57 * 60_000, start, windowMs, reserveMs), true);
  assert.equal(canScheduleAnotherAttempt(start + 30 * 60_000, start, windowMs, reserveMs, perTaskMs), true);
  assert.equal(canScheduleAnotherAttempt(start + 35 * 60_000, start, windowMs, reserveMs, perTaskMs), false, '剩余 25m 放不下 25m 题 + 3m 收尾');
  assert.equal(computeGainedCorrect(2, 5), 3);
  assert.equal(computeGainedCorrect(2, 2), 0, '已有 flag 不算本轮新增贡献');
  assert.equal(assignSlotNetwork(0, 30001).containerIp, '172.32.0.20');
  assert.equal(assignSlotNetwork(2, 30002).slotId, 's2');
  assert.throws(() => assignSlotNetwork(999, 30001));
});

test('validateRunConfig 参数硬校验（含 hosted 网关 URL 基本校验）', () => {
  const base: TsecRunConfig = {
    runId: 'r1', runMode: 'local', slots: 3, perTaskMinutes: 25, maxAttempts: 2, windowMinutes: 480, closeReserveMinutes: 3,
    readyTimeoutSec: 90, only: [], exclude: [], rejectDedupe: true, submitRetryBudgetMs: 24_000,
    capabilities: { fsPrimitives: true, recall: true },
    model: { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high', baseUrl: 'https://api.deepseek.com/anthropic' },
    modelApiKey: 'k', platformBaseUrl: 'http://127.0.0.1:1', platformToken: 't', runRootDir: '/tmp/r',
  };
  assert.doesNotThrow(() => validateRunConfig(base));
  assert.throws(() => validateRunConfig({ ...base, slots: 0 }));
  assert.throws(() => validateRunConfig({ ...base, maxAttempts: 0 }));
  assert.throws(() => validateRunConfig({ ...base, closeReserveMinutes: 500 }));
});

test('schedulerExitCode：正常收尾=0、auth_fail_closed=2、platform_unreachable/platform_circuit_breaker=3', () => {
  assert.equal(schedulerExitCode('queue_exhausted'), 0);
  assert.equal(schedulerExitCode('window_reached'), 0);
  assert.equal(schedulerExitCode('auth_fail_closed'), 2);
  assert.equal(schedulerExitCode('platform_unreachable'), 3);
  assert.equal(schedulerExitCode('platform_circuit_breaker'), 3);
});

test('buildTsecBrief 在线题：含真实计分动力学与 awarded 透传说明，零难度哨兵与策略词泄漏', () => {
  const brief = buildTsecBrief({
    totalFlagCount: 3, initialCorrect: 1, minutes: 25,
    scopeEndpoints: ['10.10.0.5:8080', '10.10.0.5:9001'],
    description: '平台公开题面：目标服务需登录，账号 guest 密码 guest123（SIM_SENTINEL_DESC）。',
    attachmentNames: [],
  });
  assertTsecBriefPurity(brief, { forbiddenFieldValues: ['HARD_DIFF_SENTINEL_99', 98765] });
  assert.match(brief, /平台共设 3 个 flag/);
  assert.match(brief, /已确认 1 个 flag/);
  assert.match(brief, /10\.10\.0\.5:8080/);
  assert.match(brief, /SIM_SENTINEL_DESC/);
  assert.doesNotMatch(brief, /HARD_DIFF_SENTINEL_99|98765/);
  assert.doesNotMatch(brief, /rate_limited.*错误答案/);
  assert.match(brief, /这两种情况均不代表答案错误/);
});

test('buildTsecBrief 平台题面含多行/回车：折叠为单行且仍恰好 8 行，语义保留', () => {
  const description = '第一行说明\r\n第二行凭据：admin / admin\n\n第三行 flag 位置未知\r第四行';
  const brief = buildTsecBrief({
    totalFlagCount: 2, initialCorrect: 0, minutes: 30,
    scopeEndpoints: ['10.10.0.5:8080'], description, attachmentNames: [],
  });
  assertTsecBriefPurity(brief);
  assert.equal(brief.split('\n').length, 8, '题面换行不得增加 Brief 行数');
  assert.equal(brief.includes('\r'), false, '不得残留回车符');
  for (const part of ['第一行说明', '第二行凭据：admin / admin', '第三行 flag 位置未知', '第四行']) {
    assert.ok(brief.includes(part), '题面片段必须保留: ' + part);
  }
  assert.match(brief, /第一行说明 第二行凭据：admin \/ admin 第三行 flag 位置未知 第四行/);
});

test('collectBriefForbiddenFieldValues：仅对非题面公开词的 difficulty 做哨兵；题面自然词与数字 level 不误报', () => {
  assert.deepEqual(collectBriefForbiddenFieldValues({ difficulty: 'HARD_SENTINEL_99', description: '平台题面' }), ['HARD_SENTINEL_99']);
  assert.deepEqual(collectBriefForbiddenFieldValues({ difficulty: 'hard', description: '这是一个 hard 题' }), [], '题面本身含 hard 时不能当作泄漏哨兵');
  assert.deepEqual(collectBriefForbiddenFieldValues({ difficulty: '  ', description: 'x' }), []);
  assert.deepEqual(collectBriefForbiddenFieldValues({ description: 'x' }), []);
  const brief = buildTsecBrief({ totalFlagCount: 1, initialCorrect: 0, minutes: 20, scopeEndpoints: ['10.0.0.1:80'], description: '这是一个 hard 题', attachmentNames: [] });
  assert.doesNotThrow(() => assertTsecBriefPurity(brief, { forbiddenFieldValues: collectBriefForbiddenFieldValues({ difficulty: 'hard', description: '这是一个 hard 题' }) }));
  assert.throws(() => assertTsecBriefPurity(brief.replace('goal: ', 'goal: level: 1 ')), /forbidden prior pattern/);
});

test('buildTsecBrief KB 事实：挂载/未挂载如实写入 data 行且仍恰好 8 行；不宣传 KB 用法', () => {
  const base = { totalFlagCount: 2, initialCorrect: 0, minutes: 20, scopeEndpoints: ['10.10.0.5:8080'], description: '平台题面', attachmentNames: [] };
  const mounted = buildTsecBrief({ ...base, kbMounted: true });
  assertTsecBriefPurity(mounted);
  assert.equal(mounted.split('\n').length, 8);
  assert.match(mounted, /离线参考资料挂载于 \/opt\/kb。/);
  const dataLine = mounted.split('\n').find((line) => line.startsWith('data: ')) ?? '';
  assert.doesNotMatch(dataLine, /playbook|检索|建议/i, 'KB 事实行不宣传 KB 用法/内容');
  const unmounted = buildTsecBrief({ ...base, kbMounted: false });
  assertTsecBriefPurity(unmounted);
  assert.match(unmounted, /未挂载外部离线参考资料。/);
  const unknown = buildTsecBrief(base);
  assertTsecBriefPurity(unknown);
  assert.doesNotMatch(unknown, /离线参考资料/);
});

test('buildTsecBrief 离线附件题：正向声明仅限本地工作目录，不含 IP 目标；固定模板含策略词或难度值时被纯度断言拒绝', () => {
  const brief = buildTsecBrief({
    totalFlagCount: 1, initialCorrect: 0, minutes: 15,
    scopeEndpoints: [], description: '分析附件找出隐藏口令。', attachmentNames: ['capture.pcap', 'crackme.bin'],
  });
  assertTsecBriefPurity(brief);
  assert.match(brief, /仅限当前工作目录/);
  assert.match(brief, /capture\.pcap、crackme\.bin/);
  assert.throws(() => assertTsecBriefPurity(brief.replace('本地分析', '使用 nmap 先扫描')));
  assert.throws(() => assertTsecBriefPurity(brief, { forbiddenFieldValues: ['分析附件找出隐藏口令'] }), /leaked/);
});
