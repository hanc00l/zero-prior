import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeRuns, type RunRecordInput } from '../../src/metrics/summarize.ts';

// Report-as-Code 汇总纯函数：所有汇总数字从原始记录派生，禁止手抄。

function rec(runId: string, over: Partial<RunRecordInput['summary']> = {}, mOver: Partial<RunRecordInput['metrics']> = {}): RunRecordInput {
  return {
    dir: runId,
    summary: { runId, goalReached: true, timedOut: false, durationMs: 100_000, ...over },
    metrics: {
      metricsValid: true, modelSteps: 10, promptTotal: undefined,
      tokenUsage: { promptTotal: 1_000_000 },
      submissionCounts: { total: 1, accepted: 1, rejected: 0, duplicate: 0, alreadyRejected: 0, rateLimited: 0, verificationUnavailable: 0, other: 0 },
      modelRequestsAfterGoalDone: 0, danglingToolCalls: [],
      ...mOver,
    },
    manifest: { delegation: 'off', experiment: { arm: 'A' } },
  };
}

test('汇总精确对账：solve/timeout/afterDone 0 vs null/prompt 求和不丢精度', () => {
  const rows = [
    rec('r1'),
    rec('r2'),
    rec('t1', { goalReached: false, timedOut: true }, { modelRequestsAfterGoalDone: null, danglingToolCalls: ['bash:x'], promptTotal: 0, tokenUsage: { promptTotal: 500_000 } }),
  ];
  const s = summarizeRuns(rows);
  assert.equal(s.totalRuns, 3);
  assert.equal(s.goalReachedCount, 2);
  assert.equal(s.timedOutCount, 1);
  assert.equal(s.danglingRunCount, 1);
  assert.equal(s.afterDoneZeroCount, 2);
  assert.equal(s.afterDoneNullCount, 1);
  assert.equal(s.promptTokensTotal, 2_500_000);
  assert.equal(s.submissionTotals.total, 3);
  assert.equal(s.submissionTotals.accepted, 3);
  assert.equal(s.allMetricsValid, true);
});
