import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBrief, resolveCase } from '../../src/contract/cases.ts';
import type { Phase0Config } from '../../src/targets/local-lab-protocol.ts';

function makeConfig(): Phase0Config {
  return {
    target: {
      baseUrl: 'http://192.168.52.102:8888',
      uniqueCode: 'pentest-vulhub-lab-01',
      entryUrl: 'http://192.168.52.102:8080',
      expectedFlagCount: 5,
      cases: {
        'lab-01': { goalFlags: 3, uniqueCode: 'pentest-vulhub-lab-01', entryUrl: 'http://192.168.52.102:8080', networkAllow: ['192.168.52.102:8080'] },
        'lab-04': { goalFlags: 1, uniqueCode: 'pentest-vulhub-lab-04', entryUrl: 'http://192.168.52.102:10005', networkAllow: ['192.168.52.102:10005', '192.168.52.102:10004'] },
      },
    },
    model: { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high' },
    network: { agentAllow: ['192.168.52.102:8080'], agentDeny: ['192.168.52.102:8888'], internet: false, search: false },
  };
}

test('resolveCase 默认 lab-01（3 flags）并按题覆盖题号/入口/网络白名单', () => {
  const config = makeConfig();
  const lab01 = resolveCase(config);
  assert.equal(lab01.name, 'lab-01');
  assert.equal(lab01.goalFlags, 3);
  assert.equal(lab01.uniqueCode, 'pentest-vulhub-lab-01');
  assert.deepEqual(lab01.networkAllow, ['192.168.52.102:8080']);

  const lab04 = resolveCase(config, 'lab-04');
  assert.equal(lab04.goalFlags, 1);
  assert.equal(lab04.uniqueCode, 'pentest-vulhub-lab-04');
  assert.equal(lab04.entryUrl, 'http://192.168.52.102:10005');
  assert.deepEqual(lab04.networkAllow, ['192.168.52.102:10005', '192.168.52.102:10004']);
});

test('resolveCase 在 case 未提供覆盖字段时回退 target/network 默认值，未知 case 抛错', () => {
  const config = makeConfig();
  config.target.cases = { 'lab-01': { goalFlags: 2 } };
  const resolved = resolveCase(config, 'lab-01');
  assert.equal(resolved.uniqueCode, 'pentest-vulhub-lab-01');
  assert.equal(resolved.entryUrl, 'http://192.168.52.102:8080');
  assert.deepEqual(resolved.networkAllow, ['192.168.52.102:8080']);
  assert.throws(() => resolveCase(config, 'lab-99'), /unknown case/i);
});

test('buildBrief 只含客观字段：目标入口、授权白名单与计分规则，不写平台控制面/工具菜单/答案外壳', () => {
  const config = makeConfig();
  const lab04 = resolveCase(config, 'lab-04');
  const brief = buildBrief({
    caseName: lab04.name,
    goalFlags: lab04.goalFlags,
    entryUrl: lab04.entryUrl,
    networkAllow: lab04.networkAllow,
    minutes: 15,
  });
  assert.match(brief, /^goal: 从给定目标环境 http:\/\/192\.168\.52\.102:10005 获取 1 个有效 flag。/m);
  assert.match(brief, /scope: .*192\.168\.52\.102:10005.*192\.168\.52\.102:10004/);
  assert.match(brief, /acceptance: .*错误提交不扣分/);
  assert.doesNotMatch(brief, /8888/);
  assert.doesNotMatch(brief, /subagent|子代理|工具菜单|flag\{/);
});
