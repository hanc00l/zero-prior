import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMemoryPoolName, buildPersistenceDataLine } from '../../src/contract/persistence.ts';

// 持久自我工作空间（Earned Prior 土壤）契约纯函数测试。

test('validateMemoryPoolName 接受合法池名并拒绝路径穿越与非法字符', () => {
  assert.equal(validateMemoryPoolName('pilot-1'), 'pilot-1');
  assert.equal(validateMemoryPoolName('Pool_A.2'), 'Pool_A.2');
  for (const bad of ['', '.', '..', '../x', 'a/b', 'a b', '-lead', 'x'.repeat(65)]) {
    assert.throws(() => validateMemoryPoolName(bad), /invalid memoryPool/, 'should reject: ' + bad);
  }
});

test('buildPersistenceDataLine 仅客观陈述跨会话保留与来源动力学，不含笔记/总结/建议等策略词', () => {
  assert.equal(buildPersistenceDataLine(false, '未挂载外部离线参考资料。'), 'data: 未挂载外部离线参考资料。');
  const line = buildPersistenceDataLine(true, '未挂载外部离线参考资料。');
  assert.match(line, /^data: /);
  assert.match(line, /\/persist/);
  assert.match(line, /跨会话保留/);
  assert.match(line, /前序会话写入/);
  assert.doesNotMatch(line, /笔记|总结|经验|建议|应该|记忆策略/);
  const withKb = buildPersistenceDataLine(true, '离线参考资料挂载于 /opt/kb。');
  assert.match(withKb, /\/opt\/kb/);
  assert.match(withKb, /\/persist/);
});
