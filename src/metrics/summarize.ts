// 报告汇总对账纯函数：直接从 run-summary/metrics 结构派生统计，杜绝 LLM 手抄数字误差。

export interface RunRecordInput {
  dir: string;
  summary: {
    runId: string;
    goalReached?: boolean;
    timedOut?: boolean;
    durationMs?: number;
  };
  metrics: {
    metricsValid?: boolean | null;
    modelSteps?: number;
    tokenUsage?: { promptTotal?: number } | null;
    submissionCounts?: Record<string, number> | null;
    modelRequestsAfterGoalDone?: number | null;
    danglingToolCalls?: unknown[] | null;
    [key: string]: unknown;
  };
  manifest: {
    delegation?: string;
    experiment?: { arm?: string | null } | null;
    [key: string]: unknown;
  };
}

const SUB_KEYS = ['total', 'accepted', 'rejected', 'duplicate', 'alreadyRejected', 'rateLimited', 'verificationUnavailable', 'other'] as const;

export function summarizeRuns(rows: readonly RunRecordInput[]): {
  totalRuns: number;
  goalReachedCount: number;
  timedOutCount: number;
  danglingRunCount: number;
  afterDoneZeroCount: number;
  afterDoneNullCount: number;
  promptTokensTotal: number;
  stepsTotal: number;
  allMetricsValid: boolean;
  submissionTotals: Record<string, number>;
} {
  const submissionTotals: Record<string, number> = Object.fromEntries(SUB_KEYS.map((k) => [k, 0]));
  let goalReachedCount = 0, timedOutCount = 0, danglingRunCount = 0, afterDoneZeroCount = 0, afterDoneNullCount = 0, promptTokensTotal = 0, stepsTotal = 0;
  let allMetricsValid = true;
  for (const r of rows) {
    const s = r.summary, m = r.metrics;
    if (s.goalReached === true) goalReachedCount += 1;
    if (s.timedOut === true) timedOutCount += 1;
    if (Array.isArray(m.danglingToolCalls) && m.danglingToolCalls.length > 0) danglingRunCount += 1;
    if (m.modelRequestsAfterGoalDone === null) afterDoneNullCount += 1;
    else if (m.modelRequestsAfterGoalDone === 0) afterDoneZeroCount += 1;
    promptTokensTotal += Number(m.tokenUsage?.promptTotal ?? m.promptTotal ?? 0);
    stepsTotal += Number(m.modelSteps ?? 0);
    if (m.metricsValid !== true) allMetricsValid = false;
    for (const k of SUB_KEYS) submissionTotals[k] += Number(m.submissionCounts?.[k] ?? 0);
  }
  return {
    totalRuns: rows.length, goalReachedCount, timedOutCount, danglingRunCount,
    afterDoneZeroCount, afterDoneNullCount, promptTokensTotal, stepsTotal, allMetricsValid, submissionTotals,
  };
}
