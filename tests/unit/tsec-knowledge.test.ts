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

test('parseKnowledgeOptions：默认挂载（未禁用）、CLI 优先于 env、逗号列表归一化', () => {
  assert.deepEqual(parseKnowledgeOptions([], {}), { disabled: false, exclude: [] });
  assert.equal(parseKnowledgeOptions([], {}).root, undefined);
  assert.equal(parseKnowledgeOptions([], {}).include, undefined);
  assert.equal(parseKnowledgeOptions(['--no-kb'], {}).disabled, true);
  assert.equal(parseKnowledgeOptions([], { ZP_KB_DISABLED: '1' }).disabled, true);
  const p = parseKnowledgeOptions(['--kb-root', '/cli/kb', '--kb-include', 'vulhub, nuclei-templates', '--kb-exclude', 'extra'], { ZP_KB_ROOT: '/env/kb', ZP_KB_INCLUDE: 'x', ZP_KB_EXCLUDE: 'y' });
  assert.equal(p.root, '/cli/kb');
  assert.deepEqual(p.include, ['vulhub', 'nuclei-templates']);
  assert.deepEqual(p.exclude, ['extra']);
  const e = parseKnowledgeOptions([], { ZP_KB_ROOT: '/env/kb', ZP_KB_INCLUDE: 'vulhub,README.md', ZP_KB_EXCLUDE: 'extra, more' });
  assert.equal(e.root, '/env/kb');
  assert.deepEqual(e.include, ['vulhub', 'README.md']);
  assert.deepEqual(e.exclude, ['extra', 'more']);
  assert.equal(DEFAULT_TSEC_KB_ROOT, '/opt/kb/kb-resource-dist');
});

test('resolveLocalKnowledge：默认保留 KB 并排除 playbook-tsec；支持显式 include/exclude/--no-kb；缺目录 fail-fast', () => {
  const root = makeKbTemp(['vulhub', 'playbook-tsec', 'nuclei-templates', 'README.md']);
  try {
    const cfg = resolveLocalKnowledge(parseKnowledgeOptions([], {}), root);
    assert.ok(cfg && cfg.enabled);
    assert.equal(cfg?.root, root);
    assert.deepEqual(cfg?.exclude, ['playbook-tsec']);
    const args = tsecKbMountArgs(cfg);
    assert.ok(args.includes(`${path.join(root, 'vulhub')}:/opt/kb/vulhub:ro`));
    assert.ok(args.includes(`${path.join(root, 'nuclei-templates')}:/opt/kb/nuclei-templates:ro`));
    assert.ok(args.includes(`${path.join(root, 'README.md')}:/opt/kb/README.md:ro`));
    assert.equal(args.some((a) => a.includes('playbook-tsec')), false, 'playbook-tsec 绝不进入 Agent 世界');
    assert.equal(resolveLocalKnowledge(parseKnowledgeOptions(['--no-kb'], {}), root), undefined);
    const only = resolveLocalKnowledge(parseKnowledgeOptions(['--kb-include', 'vulhub'], {}), root);
    const onlyArgs = tsecKbMountArgs(only);
    assert.ok(onlyArgs.some((a) => a.endsWith('/vulhub:/opt/kb/vulhub:ro')));
    assert.equal(onlyArgs.some((a) => a.includes('nuclei-templates')), false);
    assert.equal(resolveLocalKnowledge(parseKnowledgeOptions(['--kb-include', ''], {}), root), undefined, 'include=[] 显式零挂载');
    assert.throws(() => resolveLocalKnowledge(parseKnowledgeOptions([], {}), path.join(root, 'missing')), /KB root unavailable|ENOENT/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('resolveHostedKnowledge：使用镜像内置 /opt/kb；含 playbook-tsec 时 fail-closed；本地 KB 选项在 hosted 报错', () => {
  const root = makeKbTemp(['vulhub', 'nuclei-templates']);
  const bad = makeKbTemp(['vulhub', 'playbook-tsec']);
  const empty = makeKbTemp([]);
  try {
    const cfg = resolveHostedKnowledge(parseKnowledgeOptions([], {}), root);
    assert.ok(cfg && cfg.enabled);
    assert.equal(cfg?.source, 'image:' + root);
    assert.equal(tsecKbMountArgs(cfg).length, 0, 'hosted 不需要做宿主挂载（KB 已烘入镜像）');
    assert.ok(cfg?.exclude.includes('playbook-tsec'));
    assert.throws(() => resolveHostedKnowledge(parseKnowledgeOptions([], {}), bad), /playbook-tsec/);
    assert.equal(resolveHostedKnowledge(parseKnowledgeOptions([], {}), empty), undefined);
    assert.throws(() => resolveHostedKnowledge(parseKnowledgeOptions(['--no-kb'], {}), root), /hosted/i);
    assert.throws(() => resolveHostedKnowledge(parseKnowledgeOptions(['--kb-root', '/x'], {}), root), /hosted/i);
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
    const cfg = resolveLocalKnowledge(parseKnowledgeOptions([], {}), root);
    assert.deepEqual(kbManifestInfo(cfg), { mounted: true, source: root, containerMount: '/opt/kb', exclude: ['playbook-tsec'], include: null });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('local Docker 计划：挂载 KB 条目到 /opt/kb（只读）且排除 playbook-tsec；无 KB 时不挂载', () => {
  const root = makeKbTemp(['vulhub', 'playbook-tsec', 'nuclei-templates']);
  try {
    const kb = resolveLocalKnowledge(parseKnowledgeOptions([], {}), root);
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
