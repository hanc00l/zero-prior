import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseKnowledgeOptions, resolveLocalKnowledge, resolveHostedKnowledge, kbManifestInfo, tsecKbMountArgs, DEFAULT_TSEC_KB_ROOT } from '../../src/scheduler/knowledge.ts';
import { buildLocalDockerPlan } from '../../src/scheduler/executor-local.ts';

function makeKbTemp(entries: string[]): string {
  const root = mkdtempSync(path.join(os.tmpdir(), 'zp-tsec-kb-'));
  for (const e of entries) {
    if (e.endsWith('.md')) writeFileSync(path.join(root, e), 'kb');
    else mkdirSync(path.join(root, e), { recursive: true });
  }
  return root;
}

test('parseKnowledgeOptions：2027-01-02 起默认关闭 KB；仅显式 --kb / ZP_KB_ENABLED 才启用；CLI 优先于 env；逗号列表归一化', () => {
  assert.deepEqual(parseKnowledgeOptions([], {}), { disabled: true, explicit: 'default', exclude: [] });
  assert.equal(parseKnowledgeOptions([], {}).root, undefined);
  assert.equal(parseKnowledgeOptions([], {}).include, undefined);
  assert.deepEqual(parseKnowledgeOptions(['--kb'], {}), { disabled: false, explicit: 'on', exclude: [] });
  assert.equal(parseKnowledgeOptions(['--no-kb'], {}).disabled, true);
  assert.equal(parseKnowledgeOptions(['--no-kb'], {}).explicit, 'off');
  assert.equal(parseKnowledgeOptions([], { ZP_KB_DISABLED: '1' }).disabled, true);
  assert.equal(parseKnowledgeOptions([], { ZP_KB_ENABLED: '1' }).disabled, false);
  assert.equal(parseKnowledgeOptions([], { ZP_KB_ENABLED: '1' }).explicit, 'on');
  assert.equal(parseKnowledgeOptions(['--kb'], { ZP_KB_DISABLED: '1' }).disabled, false, 'CLI 开启优先于 env 关闭');
  assert.equal(parseKnowledgeOptions(['--no-kb'], { ZP_KB_ENABLED: '1' }).disabled, true, 'CLI 关闭优先于 env 开启');
  assert.equal(parseKnowledgeOptions(['--kb', '--no-kb'], {}).disabled, true, '同时给出时显式关闭优先');
  assert.equal(parseKnowledgeOptions(['--kb-include', 'vulhub'], {}).disabled, true, '范围参数不得隐式开启 KB');
  const p = parseKnowledgeOptions(['--kb', '--kb-root', '/cli/kb', '--kb-include', 'vulhub, nuclei-templates', '--kb-exclude', 'extra'], { ZP_KB_ROOT: '/env/kb', ZP_KB_INCLUDE: 'x', ZP_KB_EXCLUDE: 'y' });
  assert.equal(p.root, '/cli/kb');
  assert.deepEqual(p.include, ['vulhub', 'nuclei-templates']);
  assert.deepEqual(p.exclude, ['extra']);
  const e = parseKnowledgeOptions([], { ZP_KB_ENABLED: '1', ZP_KB_ROOT: '/env/kb', ZP_KB_INCLUDE: 'vulhub,README.md', ZP_KB_EXCLUDE: 'extra, more' });
  assert.equal(e.root, '/env/kb');
  assert.deepEqual(e.include, ['vulhub', 'README.md']);
  assert.deepEqual(e.exclude, ['extra', 'more']);
  assert.equal(DEFAULT_TSEC_KB_ROOT, '/opt/kb/kb-resource-dist');
});

test('resolveLocalKnowledge：默认不挂载；显式 --kb 才挂载并排除 playbook-tsec；支持 include/exclude；缺目录 fail-fast', () => {
  const root = makeKbTemp(['vulhub', 'playbook-tsec', 'nuclei-templates', 'README.md']);
  try {
    assert.equal(resolveLocalKnowledge(parseKnowledgeOptions([], {}), root), undefined, '默认关闭 KB');
    assert.equal(resolveLocalKnowledge(parseKnowledgeOptions(['--no-kb'], {}), root), undefined);
    const cfg = resolveLocalKnowledge(parseKnowledgeOptions(['--kb'], {}), root);
    assert.ok(cfg && cfg.enabled);
    assert.equal(cfg?.root, root);
    assert.deepEqual(cfg?.exclude, ['playbook-tsec']);
    const args = tsecKbMountArgs(cfg);
    assert.ok(args.includes(`${path.join(root, 'vulhub')}:/opt/kb/vulhub:ro`));
    assert.ok(args.includes(`${path.join(root, 'nuclei-templates')}:/opt/kb/nuclei-templates:ro`));
    assert.ok(args.includes(`${path.join(root, 'README.md')}:/opt/kb/README.md:ro`));
    assert.equal(args.some((a) => a.includes('playbook-tsec')), false, 'playbook-tsec 绝不进入 Agent 世界');
    const only = resolveLocalKnowledge(parseKnowledgeOptions(['--kb', '--kb-include', 'vulhub'], {}), root);
    const onlyArgs = tsecKbMountArgs(only);
    assert.ok(onlyArgs.some((a) => a.endsWith('/vulhub:/opt/kb/vulhub:ro')));
    assert.equal(onlyArgs.some((a) => a.includes('nuclei-templates')), false);
    assert.equal(resolveLocalKnowledge(parseKnowledgeOptions(['--kb', '--kb-include', ''], {}), root), undefined, 'include=[] 显式零挂载');
    assert.throws(() => resolveLocalKnowledge(parseKnowledgeOptions(['--kb'], {}), path.join(root, 'missing')), /KB root unavailable|ENOENT/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('resolveHostedKnowledge：默认关闭（镜像含 KB 时 fail-closed 提示重建或 --kb）；显式 --kb 才启用并校验 playbook-tsec；本地 KB 选项在 hosted 报错', () => {
  const root = makeKbTemp(['vulhub', 'nuclei-templates']);
  const bad = makeKbTemp(['vulhub', 'playbook-tsec']);
  const empty = makeKbTemp([]);
  try {
    assert.throws(() => resolveHostedKnowledge(parseKnowledgeOptions([], {}), root), /baked KB|disabled by default|--kb/, '镜像含 KB 但默认关闭 → fail-closed');
    const cfg = resolveHostedKnowledge(parseKnowledgeOptions(['--kb'], {}), root);
    assert.ok(cfg && cfg.enabled);
    assert.equal(cfg?.source, 'image:' + root);
    assert.equal(tsecKbMountArgs(cfg).length, 0, 'hosted 不需要做宿主挂载（KB 已烘入镜像）');
    assert.ok(cfg?.exclude.includes('playbook-tsec'));
    assert.throws(() => resolveHostedKnowledge(parseKnowledgeOptions(['--kb'], {}), bad), /playbook-tsec/);
    assert.throws(() => resolveHostedKnowledge(parseKnowledgeOptions(['--kb'], {}), empty), /no KB|explicitly enabled/i, '显式启用但镜像无 KB → fail-closed');
    assert.equal(resolveHostedKnowledge(parseKnowledgeOptions([], {}), empty), undefined, '默认关闭且镜像无 KB → 正常无 KB');
    assert.equal(resolveHostedKnowledge(parseKnowledgeOptions(['--no-kb'], {}), empty), undefined);
    assert.throws(() => resolveHostedKnowledge(parseKnowledgeOptions(['--no-kb'], {}), root), /baked KB|disabled by default/);
    assert.throws(() => resolveHostedKnowledge(parseKnowledgeOptions(['--kb', '--kb-root', '/x'], {}), root), /hosted/i);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(bad, { recursive: true, force: true });
    rmSync(empty, { recursive: true, force: true });
  }
});

test('kbManifestInfo：如实记录 mounted/source/exclude/include/containerMount', () => {
  assert.deepEqual(kbManifestInfo(undefined), { mounted: false, source: null, containerMount: '/opt/kb', exclude: ['playbook-tsec'], include: null });
  const root = makeKbTemp(['vulhub', 'playbook-tsec']);
  try {
    const cfg = resolveLocalKnowledge(parseKnowledgeOptions(['--kb'], {}), root);
    assert.deepEqual(kbManifestInfo(cfg), { mounted: true, source: root, containerMount: '/opt/kb', exclude: ['playbook-tsec'], include: null });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('local Docker 计划：挂载 KB 条目到 /opt/kb（只读）且排除 playbook-tsec；无 KB 时不挂载', () => {
  const root = makeKbTemp(['vulhub', 'playbook-tsec', 'nuclei-templates']);
  try {
    const kb = resolveLocalKnowledge(parseKnowledgeOptions(['--kb'], {}), root);
    const input = {
      runId: 'r', uniqueCode: 'u', attempt: 1, slotIndex: 0, workspaceDir: '/tmp/w', dshHome: '/tmp/d', taskRunDir: '/tmp/t',
      brief: 'goal: x', submitUrl: 'http://172.32.0.1:12345/submit', submitToken: 'tok', maxMs: 1200000,
      modelBaseUrl: 'https://api.deepseek.com/anthropic', modelApiKey: 'local-key', modelProvider: 'deepseek-official', modelId: 'deepseek-flash', modelReasoning: 'high',
      capabilities: { fsPrimitives: true, recall: true }, runMode: 'local' as const, targetEndpoints: ['10.1.1.1:80'],
      slotNetwork: { slotId: 's0', containerIp: '172.32.0.20', submitPort: 12345 },
      localImage: 'zero-prior-local:latest', knowledge: kb,
    };
    const plan = buildLocalDockerPlan(input, 'zp-test-kb', { baseUrl: 'https://api.deepseek.com/anthropic', host: 'api.deepseek.com', port: 443, addresses: ['1.2.3.4'] });
    const s = plan.dockerArgs.join(' ');
    assert.ok(s.includes(`${path.join(root, 'vulhub')}:/opt/kb/vulhub:ro`));
    assert.ok(s.includes(`${path.join(root, 'nuclei-templates')}:/opt/kb/nuclei-templates:ro`));
    assert.equal(s.includes('playbook-tsec'), false, 'KB 挂载不得包含 playbook-tsec');
    const noKbPlan = buildLocalDockerPlan({ ...input, knowledge: undefined }, 'zp-test-nokb', { baseUrl: 'https://api.deepseek.com/anthropic', host: 'api.deepseek.com', port: 443, addresses: ['1.2.3.4'] });
    assert.equal(noKbPlan.dockerArgs.join(' ').includes('/opt/kb'), false, '未配置/禁用 KB 时不挂载 /opt/kb');
  } finally { rmSync(root, { recursive: true, force: true }); }
});
