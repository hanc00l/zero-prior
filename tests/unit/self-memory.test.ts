import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync, symlinkSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeTreeDigest, openSelfMemorySession } from '../../src/world/self-memory.ts';

// 持久自我工作空间文件系统机制测试（目录权限、锁外置、两轮跨会话连续性、符号链接不跟随）。

test('computeTreeDigest 绑定相对路径与内容，区分新增/修改且绝不跟随符号链接', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'zp-digest-'));
  try {
    const missing = await computeTreeDigest(path.join(root, 'does-not-exist'));
    assert.equal(missing.exists, false);
    assert.equal(missing.fileCount, 0);
    const d1 = path.join(root, 'pool');
    mkdirSync(d1);
    writeFileSync(path.join(d1, 'a.txt'), 'hello');
    const dA = await computeTreeDigest(d1);
    assert.equal(dA.exists, true);
    assert.equal(dA.fileCount, 1);
    assert.equal(dA.totalBytes, 5);
    writeFileSync(path.join(d1, 'b.txt'), 'world');
    const dB = await computeTreeDigest(d1);
    assert.notEqual(dA.sha256, dB.sha256);
    // 指向外部文件的符号链接：只计数不跟随读取内容
    const outside = path.join(root, 'outside-secret.txt');
    writeFileSync(outside, 'TOP_SECRET_OUTSIDE');
    symlinkSync(outside, path.join(d1, 'link.txt'));
    const dC = await computeTreeDigest(d1);
    assert.equal(dC.symlinkCount, 1);
    assert.equal(dC.fileCount, 2);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('openSelfMemorySession 两轮跨会话连续：第 2 轮 preDigest 等于第 1 轮 postDigest；host 不在土壤里写任何文件', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'zp-selfmem-'));
  try {
    const s1 = await openSelfMemorySession(root, 'pilot-1');
    assert.equal(s1.initiallyEmpty, true);
    assert.equal(statSync(s1.hostDir).mode & 0o777, 0o700);
    // 模拟第 1 轮 Agent 在土壤里写入自己的内容
    writeFileSync(path.join(s1.hostDir, 'note-of-its-own.txt'), 'SELF_CONTENT_1');
    const end1 = await s1.finish();
    assert.equal(end1.post.fileCount, 1);
    // 检查土壤里只有 Agent 写的 1 个文件（锁文件在 state/.locks 外置）
    assert.deepEqual(readdirSync(s1.hostDir), ['note-of-its-own.txt']);

    // 第 2 轮：继承上一轮土壤
    const s2 = await openSelfMemorySession(root, 'pilot-1');
    assert.equal(s2.initiallyEmpty, false);
    assert.equal(s2.pre.sha256, end1.post.sha256);
    assert.equal(readFileSync(path.join(s2.hostDir, 'note-of-its-own.txt'), 'utf8'), 'SELF_CONTENT_1');
    await s2.finish();

    // 池隔离：不同 pool 完全看不到其他池内容
    const sOther = await openSelfMemorySession(root, 'pilot-other');
    assert.equal(sOther.initiallyEmpty, true);
    assert.equal(readdirSync(sOther.hostDir).length, 0);
    await sOther.finish();
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('同一 pool 在会话未释放时重复开启抛 self_memory_busy（防并发撕裂自我记忆）', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'zp-selfmem-lock-'));
  try {
    const s1 = await openSelfMemorySession(root, 'pilot-1');
    await assert.rejects(() => openSelfMemorySession(root, 'pilot-1'), /runner_busy|self_memory_busy/);
    await s1.finish();
    // 释放后可重开
    const s2 = await openSelfMemorySession(root, 'pilot-1');
    await s2.finish();
  } finally { rmSync(root, { recursive: true, force: true }); }
});
