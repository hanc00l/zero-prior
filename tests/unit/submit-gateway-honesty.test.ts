import test from 'node:test';
import assert from 'node:assert/strict';
import { SubmitServer } from '../../src/oracle/submit-gateway.ts';
import type { LocalLabTarget, SubmitResult } from '../../src/targets/local-lab.ts';
import type { NonFlagEvalResult } from '../../src/oracle/submit-gateway.ts';

// 门卫反馈诚实契约测试（宪法第四条）：Oracle 故障绝不判错，绝不写入 rejectedSet。
// 使用真实 HTTP 服务（127.0.0.1 随机端口），不访问任何外部网络/靶场。

async function withServer(
  opts: { evaluate?: (input: { value: string }) => Promise<NonFlagEvalResult>; target?: Partial<LocalLabTarget> },
  fn: (post: (body: Record<string, unknown>) => Promise<Record<string, unknown>>, server: SubmitServer) => Promise<void>,
): Promise<void> {
  const server = new SubmitServer({
    goalFlags: 1,
    host: '127.0.0.1',
    port: 0,
    token: 'test-submit-token-honesty',
    ...(opts.target ? { target: opts.target as LocalLabTarget } : {}),
    ...(opts.evaluate ? { evaluate: opts.evaluate as never } : {}),
  });
  const info = await server.start();
  const post = async (body: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const res = await fetch(info.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-zp-submit-token': 'test-submit-token-honesty' },
      body: JSON.stringify(body),
    });
    return await res.json() as Record<string, unknown>;
  };
  try { await fn(post, server); } finally { await server.stop(); }
}

test('阳性1：非平台有效答案返回 accepted 并 done=true', async () => {
  await withServer({ evaluate: async () => ({ verdict: 'accepted' }) }, async (post) => {
    const r = await post({ kind: 'answer', value: 'correct-answer' });
    assert.equal(r.verdict, 'accepted');
    assert.equal(r.done, true);
  });
});

test('阳性2（核心）：evaluate 抛异常后回 verification_unavailable，同值重投不被 already_rejected 拦截并恢复成功', async () => {
  let calls = 0;
  await withServer({
    evaluate: async () => {
      calls += 1;
      if (calls === 1) throw new Error('simulated verifier crash');
      return { verdict: 'accepted' };
    },
  }, async (post, server) => {
    const r1 = await post({ kind: 'answer', value: 'candidate-x' });
    assert.equal(r1.verdict, 'verification_unavailable');
    assert.equal(r1.done, false);
    assert.equal((r1.progress as Record<string, unknown>).goalAccepted, 0);
    assert.deepEqual(server.getAcceptedValues(), []);

    const r2 = await post({ kind: 'answer', value: 'candidate-x' });
    assert.equal(r2.verdict, 'accepted');
    assert.equal(r2.done, true);
    assert.equal(calls, 2, '故障后的同值重投必须重新触发 evaluate，不得被 rejectedSet 拦截');
    assert.deepEqual(server.getAcceptedValues(), ['candidate-x']);
  });
});

test('阴性1：真实错误答案回 rejected，同值重投回 already_rejected 且不重复调 Oracle', async () => {
  let calls = 0;
  await withServer({
    evaluate: async () => { calls += 1; return { verdict: 'rejected', reason: 'wrong_answer' }; },
  }, async (post) => {
    const r1 = await post({ kind: 'answer', value: 'wrong-one' });
    assert.equal(r1.verdict, 'rejected');
    const r2 = await post({ kind: 'answer', value: 'wrong-one' });
    assert.equal(r2.verdict, 'already_rejected');
    assert.equal(calls, 1);
  });
});

test('阴性2：evaluate 显式返回 verification_unavailable 时不判错、不污染 rejectedSet、不写入 acceptedValues', async () => {
  let calls = 0;
  await withServer({
    evaluate: async (): Promise<NonFlagEvalResult> => {
      calls += 1;
      return calls === 1 ? { verdict: 'verification_unavailable', reason: 'verification_unavailable' } : { verdict: 'accepted' };
    },
  }, async (post, server) => {
    const r1 = await post({ kind: 'answer', value: 'cand-y' });
    assert.equal(r1.verdict, 'verification_unavailable');
    const r2 = await post({ kind: 'answer', value: 'cand-y' });
    assert.equal(r2.verdict, 'accepted');
    assert.equal(calls, 2);
    assert.deepEqual(server.getAcceptedValues(), ['cand-y']);
  });
});

test('阴性3：平台 Oracle 抛异常（如平台鉴权故障）时 flag 回执为 verification_unavailable 且不判 rejected', async () => {
  let calls = 0;
  const fakeTarget: Partial<LocalLabTarget> = {
    submitFlag: async (): Promise<SubmitResult> => {
      calls += 1;
      if (calls === 1) throw new Error('simulated platform 401');
      return { verdict: 'accepted', correctCount: 1, totalCount: 1, httpStatus: 200 };
    },
  };
  await withServer({ target: fakeTarget }, async (post, server) => {
    const r1 = await post({ kind: 'flag', value: 'flag{nonhex-fake-for-unit-test}' });
    assert.equal(r1.verdict, 'verification_unavailable');
    const r2 = await post({ kind: 'flag', value: 'flag{nonhex-fake-for-unit-test}' });
    assert.equal(r2.verdict, 'accepted');
    assert.equal(calls, 2);
    assert.deepEqual(server.getAcceptedValues(), ['flag{nonhex-fake-for-unit-test}']);
  });
});
