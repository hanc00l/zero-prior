import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 质量门脚本测试：用临时目录构造正/负样例，避免依赖真实凭据或网络。

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

function runScript(name: string, root: string): { status: number | null; output: string } {
  const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts', name), root], { encoding: 'utf8' });
  return { status: res.status, output: (res.stdout ?? '') + (res.stderr ?? '') };
}

function withTmp(fn: (dir: string) => void): void {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'zp-gate-'));
  try { fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('check-docs：相对链接可达时通过，死链时失败并报告文件', () => {
  withTmp((dir) => {
    mkdirSync(path.join(dir, 'docs'), { recursive: true });
    writeFileSync(path.join(dir, 'docs', 'target.md'), '# 目标\n', 'utf8');
    writeFileSync(path.join(dir, 'docs', 'index.md'), '[目标](target.md) 与 [外链](https://example.com/)\n', 'utf8');
    const ok = runScript('check-docs.ts', dir);
    assert.equal(ok.status, 0, ok.output);
    writeFileSync(path.join(dir, 'docs', 'index.md'), '[死链](missing.md)\n', 'utf8');
    const bad = runScript('check-docs.ts', dir);
    assert.notEqual(bad.status, 0);
    assert.match(bad.output, /missing\.md/);
  });
});

test('check-secrets：干净目录通过，Bearer token 与私钥形态命中时失败', () => {
  withTmp((dir) => {
    writeFileSync(path.join(dir, 'clean.md'), '# 文档\n使用环境变量 PVLBENCH_TOKEN 注入，不落盘。\n', 'utf8');
    const ok = runScript('check-secrets.ts', dir);
    assert.equal(ok.status, 0, ok.output);
    writeFileSync(path.join(dir, 'leak.md'), 'Authorization: Bearer ' + 'a'.repeat(32) + '\n', 'utf8');
    const bad = runScript('check-secrets.ts', dir);
    assert.notEqual(bad.status, 0);
    assert.match(bad.output, /leak\.md/);
  });
});

test('check-secrets：真实 flag 形态与私钥形态命中时失败', () => {
  withTmp((dir) => {
    writeFileSync(path.join(dir, 'flag.txt'), 'answer=' + 'flag{' + 'a'.repeat(24) + '}\n', 'utf8');
    const flagRes = runScript('check-secrets.ts', dir);
    assert.notEqual(flagRes.status, 0);
    writeFileSync(path.join(dir, 'flag.txt'), 'clean\n', 'utf8');
    writeFileSync(path.join(dir, 'key.pem'), '-----BEGIN RSA ' + 'PRIVATE KEY-----\n', 'utf8');
    const keyRes = runScript('check-secrets.ts', dir);
    assert.notEqual(keyRes.status, 0);
  });
});
