import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { acquireRunLock } from '../../src/world/run-lock.ts';

// runner 互斥锁测试（机制防并发互删防火墙，不依赖 prompt 自觉）。

test('互斥与释放：持锁期间第二个 acquire 抛 runner_busy；release 后可重新获取；release 幂等', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'zp-lock-'));
  try {
    const lockPath = path.join(dir, 'runner.lock');
    const release1 = await acquireRunLock(lockPath);
    await assert.rejects(() => acquireRunLock(lockPath), /runner_busy/);
    await release1();
    await release1();
    const release2 = await acquireRunLock(lockPath);
    await release2();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('陈旧锁恢复：锁内 PID 已死亡时清理重试成功', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'zp-lock-stale-'));
  try {
    const lockPath = path.join(dir, 'runner.lock');
    const { mkdirSync } = await import('node:fs');
    mkdirSync(lockPath, { recursive: true });
    writeFileSync(path.join(lockPath, 'owner.json'), JSON.stringify({ pid: 99999999, createdAt: Date.now() }));
    const release = await acquireRunLock(lockPath);
    await release();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
