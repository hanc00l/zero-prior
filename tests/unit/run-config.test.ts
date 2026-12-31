import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeLocalLabRunConfig, type RunConfigFile, type TargetConfigFile } from '../../src/contract/run-config.ts';
import { loadLocalLabConfig } from '../../src/world/config.ts';

// 配置拆分（P2-M2 前目录/配置收敛）：目标配置与 RunConfig 纯合并且实际配置文件可加载。

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

function makeTarget(): TargetConfigFile {
  return {
    target: {
      baseUrl: 'http://192.168.52.102:8888',
      uniqueCode: 'pentest-vulhub-lab-01',
      entryUrl: 'http://192.168.52.102:8080',
      expectedFlagCount: 5,
      cases: {
        'lab-01': { goalFlags: 3, uniqueCode: 'pentest-vulhub-lab-01', entryUrl: 'http://192.168.52.102:8080', networkAllow: ['192.168.52.102:8080'] },
      },
    },
    knowledge: { path: '/opt/kb/kb-resource-dist', exclude: ['playbook-tsec'] },
    network: { agentAllow: ['192.168.52.102:8080'], internet: false, search: false },
    notes: '目标说明',
  };
}

function makeRun(): RunConfigFile {
  return {
    runId: 'local-lab-default',
    model: { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high', baseUrl: 'https://api.deepseek.com/anthropic' },
    delegation: 'off',
    notes: '运行说明',
  };
}

test('mergeLocalLabRunConfig 合并目标配置与 RunConfig，保留目标/model/KB/网络/delegation', () => {
  const merged = mergeLocalLabRunConfig(makeTarget(), makeRun());
  assert.equal(merged.target.uniqueCode, 'pentest-vulhub-lab-01');
  assert.equal(merged.target.cases?.['lab-01']?.goalFlags, 3);
  assert.equal(merged.model?.model, 'deepseek-flash');
  assert.equal(merged.knowledge?.path, '/opt/kb/kb-resource-dist');
  assert.deepEqual(merged.network, { agentAllow: ['192.168.52.102:8080'], internet: false, search: false });
  assert.equal(merged.delegation, 'off');
  assert.match(merged.notes ?? '', /目标说明/);
  assert.match(merged.notes ?? '', /运行说明/);
});

test('mergeLocalLabRunConfig 拒绝缺少 target 或 model 的配置', () => {
  const noTarget = { ...makeTarget(), target: undefined } as unknown as TargetConfigFile;
  assert.throws(() => mergeLocalLabRunConfig(noTarget, makeRun()), /target config missing target/);
  const noModel = { ...makeRun(), model: undefined } as unknown as RunConfigFile;
  assert.throws(() => mergeLocalLabRunConfig(makeTarget(), noModel), /run config missing model/);
});

test('仓库实际配置可被 loadLocalLabConfig 加载并含 lab-01/lab-04 与默认模型', async () => {
  const cfg = await loadLocalLabConfig(ROOT);
  assert.equal(cfg.target.baseUrl, 'http://192.168.52.102:8888');
  assert.equal(cfg.target.cases?.['lab-01']?.goalFlags, 3);
  assert.equal(cfg.target.cases?.['lab-04']?.goalFlags, 1);
  assert.equal(cfg.target.cases?.['lab-02']?.mode, 'offline-platform');
  assert.equal(cfg.target.cases?.['lab-03']?.attachment, 'reverse-1.rar');
  assert.equal(cfg.model?.provider, 'deepseek-official');
  assert.equal(cfg.model?.model, 'deepseek-flash');
  assert.equal(cfg.model?.reasoningEffort, 'high');
  assert.equal(cfg.knowledge?.path, '/opt/kb/kb-resource-dist');
  assert.equal(cfg.delegation, 'off');
});

test('loadLocalLabConfig 对不存在的 run 配置抛错', async () => {
  await assert.rejects(() => loadLocalLabConfig(ROOT, 'does-not-exist'), /ENOENT|no such file/);
});

// 防止配置目录相对路径回退到旧单文件（旧 configs/phase0.json 已被拆分移除）。
test('旧 configs/phase0.json 不再存在（已拆分）', async () => {
  const { existsSync } = await import('node:fs');
  assert.equal(existsSync(path.join(ROOT, 'configs', 'phase0.json')), false);
});
