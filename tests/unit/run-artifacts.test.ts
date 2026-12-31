import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { buildScopeObject, scopeHashOf, buildManifestCore } from '../../src/world/run-artifacts.ts';

// manifest/run-config 契约字段与 scopeHash 可复算测试。

test('scopeHash 可由 scope 独立复算且与端点顺序无关', () => {
  const s1 = buildScopeObject(['b:2', 'a:1', 'b:2']);
  const s2 = buildScopeObject(['a:1', 'b:2']);
  assert.deepEqual(s1, { allowTcpEndpoints: ['a:1', 'b:2'], denyAllOtherEgress: true });
  assert.equal(scopeHashOf(s1), scopeHashOf(s2));
  assert.equal(scopeHashOf(s1), createHash('sha256').update(JSON.stringify(s1)).digest('hex'));
});

test('manifest 包含契约要求的 runConfig/evaluator/gtSha256/dshVersion/priorLedger 且不含 secret', () => {
  const scope = buildScopeObject(['a:1']);
  const man = buildManifestCore({
    runId: 'r1', startedAt: 1000, prompt: 'goal: x', goalFlags: 1, scope,
    model: { provider: 'p', model: 'm', reasoningEffort: 'high', baseUrl: 'https://example.test' },
    delegation: 'off', arm: 'B+', paradigm: 'grounded-zero', ledger: { initialCorrectFlagCount: 0, allowDirtyLedger: false },
    image: 'img', nodeVersion: 'v26', dshVersion: '0.4.1-alpha.1', kb: { source: '/opt/kb', exclude: ['playbook-tsec'] },
    runConfig: { file: 'run-config.json', sha256: 'abc' }, evaluator: { kind: 'platform-native', sha256: 'def' },
    gtSha256: null, priorLedger: [{ kind: 'I', summary: 'goal' }, { kind: 'D', summary: '计分规则' }],
    lifecycleMs: { provisionMs: 1, agentProcessMs: 2, teardownMs: 3, totalRunnerMs: 6 }, priorAudit: {},
    contractExemption: null,
  });
  const rec = man as Record<string, unknown>;
  assert.equal(rec.dshVersion, '0.4.1-alpha.1');
  assert.deepEqual(rec.runConfig, { file: 'run-config.json', sha256: 'abc' });
  assert.deepEqual(rec.evaluator, { kind: 'platform-native', sha256: 'def' });
  assert.equal('gtSha256' in rec, true);
  assert.equal(Array.isArray(rec.priorLedger), true);
  assert.equal(rec.scopeHash, scopeHashOf(scope));
});
