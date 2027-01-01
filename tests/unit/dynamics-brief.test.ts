import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDynamicsBrief } from '../../src/contract/dynamics-brief.ts';

// 范式 I 纯动力学三臂（P0 schema / P1 纯动力学 / P2 动力学+策略提示）：
// P1 为契约 v1.2 原生合规基准；P0 与 P2 属偏离，强制要求 contractExemption（机制强制登记）。

const base = {
  goalFlags: 3,
  entryUrl: 'http://192.168.52.102:8080',
  networkAllow: ['192.168.52.102:8080'],
  minutes: 12,
  kbMounted: false,
  rejectDedupe: false,
};

test('P1 纯动力学无需豁免即可生成：无策略词、无元标签、如实声明零 KB 与 rejectDedupe=false 动力学', () => {
  const { brief, contractExemption } = buildDynamicsBrief({ ...base, profile: 'P1' });
  assert.equal(contractExemption, null);
  const acc = brief.split('\n').find((l) => l.startsWith('acceptance:')) ?? '';
  assert.match(acc, /实时判定/);
  assert.match(acc, /增量为 0/);
  assert.doesNotMatch(acc, /候选|检验|试错|验证假设|规则事实/);
  assert.match(acc, /重复提交非 accepted 值会再次触发外部判定/);
  assert.doesNotMatch(acc, /already_rejected/);
  assert.match(brief, /未挂载外部离线参考资料/);
});

test('P1 在 rejectDedupe=true 时如实声明提交接口的 already_rejected 去重行为（不冒充平台原生）', () => {
  const { brief } = buildDynamicsBrief({ ...base, profile: 'P1', rejectDedupe: true });
  const acc = brief.split('\n').find((l) => l.startsWith('acceptance:')) ?? '';
  assert.match(acc, /提交接口去重策略/);
  assert.match(acc, /already_rejected/);
});

test('P0 与 P2 属于契约偏离臂：未登记 contractExemption 时抛错，登记后返回并写入返回对象', () => {
  assert.throws(() => buildDynamicsBrief({ ...base, profile: 'P0' }), /contractExemption required for P0/);
  assert.throws(() => buildDynamicsBrief({ ...base, profile: 'P2', contractExemption: '  ' }), /contractExemption required for P2/);
  const p0 = buildDynamicsBrief({ ...base, profile: 'P0', contractExemption: 'P0 schema-only pilot (expires after pilot)' });
  assert.equal(p0.contractExemption, 'P0 schema-only pilot (expires after pilot)');
  assert.doesNotMatch(p0.brief, /增量为 0/);
  const p2 = buildDynamicsBrief({ ...base, profile: 'P2', contractExemption: 'P2 strategy-hint control' });
  assert.match(p2.brief, /可用提交检验候选是否正确/);
});

test('三臂除 acceptance 行外其余字段逐字一致（含 Brief 不含 8888 与工具菜单）', () => {
  const p1 = buildDynamicsBrief({ ...base, profile: 'P1' }).brief;
  const p0 = buildDynamicsBrief({ ...base, profile: 'P0', contractExemption: 'ex' }).brief;
  const strip = (s: string) => s.split('\n').filter((l) => !l.startsWith('acceptance:')).join('\n');
  assert.equal(strip(p1), strip(p0));
  assert.doesNotMatch(p1, /8888|subagent|子代理|flag\{/);
});
