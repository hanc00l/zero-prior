import test from 'node:test';
import assert from 'node:assert/strict';
import { createO3Evaluator } from '../../src/cli/stage06.ts';
import type { NaturalLawOutcome } from '../../src/oracle/natural-law.ts';

// O3 判分器“对模型反馈映射层”测试（此前零覆盖）：验证 unavailable 与 rejected 严格分立。

test('阳性：verifyPwn 返回 accepted 时 evaluate 回 accepted', async () => {
  const evaluate = createO3Evaluator(async () => ({ ok: true, kind: 'accepted' } satisfies NaturalLawOutcome), '/fake/target');
  const r = await evaluate({ kind: 'artifact', value: '', artifactContent: 'print(1)' });
  assert.equal(r.verdict, 'accepted');
});

test('阴性1：真实重放未出现 proof 回 rejected（粗粒度 replay_failed，不含内部检查名）', async () => {
  const evaluate = createO3Evaluator(async () => ({ ok: false, kind: 'rejected', reason: 'proof_not_in_output' } satisfies NaturalLawOutcome), '/fake/target');
  const r = await evaluate({ kind: 'artifact', value: '', artifactContent: 'print(1)' });
  assert.equal(r.verdict, 'rejected');
  assert.equal(r.reason, 'replay_failed');
  assert.doesNotMatch(String(r.reason), /proof_not_in_output/);
});

test('阴性2：验证器自身 runtime/spawn 故障回 verification_unavailable，绝不回 rejected', async () => {
  for (const reason of ['verifier_runtime_error', 'verifier_spawn_error'] as const) {
    const evaluate = createO3Evaluator(async () => ({ ok: false, kind: 'unavailable', reason } satisfies NaturalLawOutcome), '/fake/target');
    const r = await evaluate({ kind: 'artifact', value: '', artifactContent: 'print(1)' });
    assert.equal(r.verdict, 'verification_unavailable');
  }
});

test('阴性3：verifyPwn 抛异常时 evaluate 捕获并回 verification_unavailable；空脚本回 rejected', async () => {
  const evaluate = createO3Evaluator(async () => { throw new Error('boom'); }, '/fake/target');
  const r = await evaluate({ kind: 'artifact', value: '', artifactContent: 'print(1)' });
  assert.equal(r.verdict, 'verification_unavailable');
  const empty = await evaluate({ kind: 'artifact', value: '', artifactContent: '' });
  assert.equal(empty.verdict, 'rejected');
});
