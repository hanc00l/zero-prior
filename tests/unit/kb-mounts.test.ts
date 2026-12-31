import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildKbMountArgs, DEFAULT_EXCLUDED_KB_ENTRIES } from '../../src/world/kb-mounts.ts';

test('buildKbMountArgs 按白名单逐项只读挂载，并排除 playbook-tsec 等指定项', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'zp-kb-test-'));
  try {
    for (const name of ['vulhub', 'playbook-tsec', 'nuclei-templates']) {
      mkdirSync(path.join(root, name));
    }
    writeFileSync(path.join(root, 'README.md'), 'kb');

    const args = buildKbMountArgs({
      kbRoot: root,
      exclude: ['playbook-tsec'],
      containerRoot: '/opt/kb',
    });

    assert.deepEqual(args, [
      '-v', `${path.join(root, 'README.md')}:/opt/kb/README.md:ro`,
      '-v', `${path.join(root, 'nuclei-templates')}:/opt/kb/nuclei-templates:ro`,
      '-v', `${path.join(root, 'vulhub')}:/opt/kb/vulhub:ro`,
    ]);
    assert.equal(args.some((arg) => arg.includes('playbook-tsec')), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('buildKbMountArgs 未传 exclude 时仍默认排除 playbook-tsec', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'zp-kb-test-'));
  try {
    mkdirSync(path.join(root, 'vulhub'));
    mkdirSync(path.join(root, 'playbook-tsec'));

    const args = buildKbMountArgs({ kbRoot: root });

    assert.deepEqual(DEFAULT_EXCLUDED_KB_ENTRIES, ['playbook-tsec']);
    assert.deepEqual(args, ['-v', `${path.join(root, 'vulhub')}:/opt/kb/vulhub:ro`]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('buildKbMountArgs 支持在默认排除之外追加排除项', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'zp-kb-test-'));
  try {
    for (const name of ['vulhub', 'playbook-tsec', 'nuclei-templates']) {
      mkdirSync(path.join(root, name));
    }

    const args = buildKbMountArgs({ kbRoot: root, exclude: ['nuclei-templates'] });

    assert.deepEqual(args, ['-v', `${path.join(root, 'vulhub')}:/opt/kb/vulhub:ro`]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
