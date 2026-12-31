import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deriveRunMetrics } from '../../src/metrics/derive.ts';

// M1d：run-metrics 时间窗与 metricsValid 硬化测试。
// 用临时 dsh-home/sessions 构造旧会话、当前会话、解析错误与悬空调用。

interface EventLike {
  type: string;
  time: number;
  data: Record<string, unknown>;
}

function userGoal(time: number): EventLike {
  return { type: 'user/message', time, data: { content: [{ type: 'text', text: 'goal: 获取 1 个 flag' }] } };
}

function assistantStep(time: number, inputTokens = 10, outputTokens = 2): EventLike {
  return { type: 'assistant/message', time, data: { usage: { inputTokens, cacheReadTokens: 0, outputTokens } } };
}

function toolCall(time: number, callId: string, name: string, args: Record<string, unknown>): EventLike {
  return { type: 'tool/call', time, data: { callId, name, arguments: JSON.stringify(args) } };
}

function toolResult(time: number, callId: string, text: string): EventLike {
  return { type: 'tool/result', time, data: { message: { toolCallId: callId, content: [{ type: 'text', text }] } } };
}

function writeSession(root: string, name: string, events: EventLike[], rawLines?: string[]): string {
  const dir = path.join(root, 'sessions', '--workspace--', name);
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'session.v4.jsonl');
  const content = rawLines ?? events.map((e) => JSON.stringify(e));
  writeFileSync(file, content.join('\n') + '\n', 'utf8');
  return file;
}

async function withHome(fn: (home: string, root: string) => Promise<void>): Promise<void> {
  const home = mkdtempSync(path.join(os.tmpdir(), 'zp-metrics-'));
  try {
    await fn(home, home);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

test('runStartedAt 过滤早于本轮开始的残留会话，仅统计当前运行会话', async () => {
  await withHome(async (home) => {
    writeSession(home, 'session-stale', [
      userGoal(100),
      assistantStep(110),
      toolCall(120, 'stale-call', 'bash', { command: 'echo stale' }),
      toolResult(130, 'stale-call', 'stale-output'),
    ]);
    writeSession(home, 'session-current', [
      userGoal(1000),
      assistantStep(1010),
      toolCall(1020, 'cur-call-1', 'bash', { command: 'echo current' }),
      toolResult(1030, 'cur-call-1', 'current-output'),
      toolCall(1040, 'cur-call-2', 'submit', { kind: 'flag', value: 'flag{zp-metrics-fixture-one}' }),
      toolResult(1050, 'cur-call-2', JSON.stringify({ verdict: 'accepted', done: true, progress: { goalAccepted: 1 } })),
    ]);
    const m = await deriveRunMetrics({ dshHomeDir: home, runStartedAt: 500 });
    assert.equal(m.metricsValid, true);
    assert.equal(m.sessionFileCount, 1);
    assert.equal(m.ignoredStaleSessionCount, 1);
    assert.equal(m.rootSessionCount, 1);
    assert.equal(m.modelSteps, 1);
    assert.equal(m.toolCallCount, 2);
    assert.deepEqual(m.toolCounts, { bash: 1, submit: 1 });
    assert.deepEqual(m.danglingToolCalls, []);
    assert.equal(m.modelRequestsAfterGoalDone, 0);
    assert.equal((m.flags as Array<Record<string, unknown>>).length, 1);
  });
});

test('未提供 runStartedAt 时不过滤历史会话（默认兼容）', async () => {
  await withHome(async (home) => {
    writeSession(home, 'session-a', [userGoal(100), assistantStep(110), toolCall(120, 'c1', 'bash', {}), toolResult(130, 'c1', 'ok')]);
    writeSession(home, 'session-b', [userGoal(200), assistantStep(210), toolCall(220, 'c2', 'bash', {}), toolResult(230, 'c2', 'ok')]);
    const m = await deriveRunMetrics({ dshHomeDir: home });
    assert.equal(m.metricsValid, true);
    assert.equal(m.sessionFileCount, 2);
    assert.equal(m.rootSessionCount, 2);
    assert.equal(m.ignoredStaleSessionCount, 0);
  });
});

test('无会话时 metricsValid=false', async () => {
  await withHome(async (home) => {
    const m = await deriveRunMetrics({ dshHomeDir: home, runStartedAt: 1 });
    assert.equal(m.metricsValid, false);
    assert.equal(m.sessionFileCount, 0);
    assert.equal(m.rootSessionCount, 0);
    assert.equal(m.toolCallCount, 0);
  });
});

test('有会话但无任何工具调用时 metricsValid=false', async () => {
  await withHome(async (home) => {
    writeSession(home, 'session-no-tools', [userGoal(1000), assistantStep(1010)]);
    const m = await deriveRunMetrics({ dshHomeDir: home, runStartedAt: 500 });
    assert.equal(m.metricsValid, false);
    assert.equal(m.rootSessionCount, 1);
    assert.equal(m.toolCallCount, 0);
  });
});

test('会话含无法解析的行时记录 parseErrors 且 metricsValid=false', async () => {
  await withHome(async (home) => {
    writeSession(home, 'session-badjson', [], [
      JSON.stringify(userGoal(1000)),
      JSON.stringify(assistantStep(1010)),
      JSON.stringify(toolCall(1020, 'bad-1', 'bash', {})),
      JSON.stringify(toolResult(1030, 'bad-1', 'ok')),
      '{"type":"assistant/message","time":1040',
    ]);
    const m = await deriveRunMetrics({ dshHomeDir: home, runStartedAt: 500 });
    assert.equal(m.metricsValid, false);
    assert.ok((m.parseErrors as string[]).length >= 1);
    assert.match((m.parseErrors as string[])[0], /session-badjson/);
  });
});

test('悬空工具调用与达标后模型请求被准确识别', async () => {
  await withHome(async (home) => {
    writeSession(home, 'session-dangling', [
      userGoal(1000),
      assistantStep(1010),
      toolCall(1020, 'dangling-1', 'bash', { command: 'sleep 100' }),
      toolCall(1030, 'submit-1', 'submit', { kind: 'flag', value: 'flag{zp-metrics-fixture-two}' }),
      toolResult(1040, 'submit-1', JSON.stringify({ verdict: 'accepted', done: true, progress: { goalAccepted: 1 } })),
      assistantStep(1050),
    ]);
    const m = await deriveRunMetrics({ dshHomeDir: home, runStartedAt: 500 });
    assert.equal(m.metricsValid, true);
    assert.equal((m.danglingToolCalls as string[]).length, 1);
    assert.match((m.danglingToolCalls as string[])[0], /bash/);
    assert.equal(m.modelRequestsAfterGoalDone, 1);
  });
});

test('子会话计入聚合统计但不上报根会话数', async () => {
  await withHome(async (home) => {
    writeSession(home, 'session-root', [
      userGoal(1000),
      assistantStep(1010, 100, 10),
      toolCall(1020, 'sub-1', 'task', {}),
      toolResult(1030, 'sub-1', 'child done'),
    ]);
    writeSession(home, 'session-child', [
      assistantStep(1025, 50, 5),
      toolCall(1026, 'child-call', 'bash', {}),
      toolResult(1027, 'child-call', 'ok'),
    ]);
    const m = await deriveRunMetrics({ dshHomeDir: home, runStartedAt: 500 });
    assert.equal(m.metricsValid, true);
    assert.equal(m.rootSessionCount, 1);
    assert.equal(m.childSessionCount, 1);
    assert.equal(m.modelSteps, 2);
    assert.equal(m.toolCallCount, 2);
    const tokens = m.tokenUsage as { inputTokens: number; outputTokens: number; totalTokens: number };
    assert.equal(tokens.inputTokens, 150);
    assert.equal(tokens.outputTokens, 15);
    assert.equal(tokens.totalTokens, 165);
  });
});

test('提交与首次提交时序指标：错误/接受/重复计数与首次提交前步数、工具调用数', async () => {
  await withHome(async (home) => {
    writeSession(home, 'session-h4', [
      userGoal(1000),
      assistantStep(1010),
      toolCall(1015, 'explore-1', 'bash', { command: 'ls' }),
      toolResult(1016, 'explore-1', 'flag{zp-h4-fixture-correct}'),
      assistantStep(1020),
      toolCall(1030, 'sub-wrong-1', 'submit', { kind: 'flag', value: 'flag{zp-h4-wrong-one}' }),
      toolResult(1035, 'sub-wrong-1', JSON.stringify({ verdict: 'rejected', reason: 'wrong_flag', done: false })),
      toolCall(1036, 'sub-wrong-1-again', 'submit', { kind: 'flag', value: 'flag{zp-h4-wrong-one}' }),
      toolResult(1037, 'sub-wrong-1-again', JSON.stringify({ verdict: 'already_rejected', reason: 'already_rejected', done: false })),
      assistantStep(1040),
      toolCall(1045, 'sub-correct', 'submit', { kind: 'flag', value: 'flag{zp-h4-fixture-correct}' }),
      toolResult(1048, 'sub-correct', JSON.stringify({ verdict: 'accepted', progress: { goalAccepted: 1 }, done: true })),
    ]);
    const m = await deriveRunMetrics({ dshHomeDir: home, runStartedAt: 500 });
    assert.equal(m.metricsValid, true);
    const counts = m.submissionCounts as Record<string, number>;
    assert.equal(counts.total, 3);
    assert.equal(counts.accepted, 1);
    assert.equal(counts.rejected, 1);
    assert.equal(counts.alreadyRejected, 1);
    assert.equal(counts.duplicate, 0);
    assert.equal(m.firstSubmitOffsetMs, 30);
    assert.equal(m.firstAcceptedSubmitOffsetMs, 48);
    assert.equal(m.modelStepsBeforeFirstSubmit, 2);
    assert.equal(m.toolCallsBeforeFirstSubmit, 1);
    const flags = m.flags as Array<Record<string, unknown>>;
    assert.equal(flags.length, 1);
    assert.equal(flags[0].firstSeenToFirstSubmitMs, 14);
  });
});

test('无提交时提交指标为空且不报错', async () => {
  await withHome(async (home) => {
    writeSession(home, 'session-nosubmit', [userGoal(1000), assistantStep(1010), toolCall(1020, 'c1', 'bash', {}), toolResult(1030, 'c1', 'ok')]);
    const m = await deriveRunMetrics({ dshHomeDir: home, runStartedAt: 500 });
    const counts = m.submissionCounts as Record<string, number>;
    assert.equal(counts.total, 0);
    assert.equal(m.firstSubmitOffsetMs, null);
    assert.equal(m.firstAcceptedSubmitOffsetMs, null);
    assert.equal(m.modelStepsBeforeFirstSubmit, null);
    assert.equal(m.toolCallsBeforeFirstSubmit, null);
  });
});
