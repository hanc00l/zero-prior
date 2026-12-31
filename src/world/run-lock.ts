import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

// 原子目录锁（无原生依赖）：防止多轮并发互删 iptables 链或抢占 8787 端口/容器 IP。

function pidAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (err) {
    return (err as NodeJS.ErrnoException)?.code === 'EPERM';
  }
}

async function isStaleLock(lockPath: string): Promise<boolean> {
  try {
    const raw = await readFile(path.join(lockPath, 'owner.json'), 'utf8');
    const parsed = JSON.parse(raw) as { pid?: unknown };
    if (typeof parsed.pid === 'number' && Number.isInteger(parsed.pid) && parsed.pid > 0) {
      return !pidAlive(parsed.pid);
    }
  } catch {
    // owner.json 尚未写完或损坏：只有目录存在超过 60s 才视为陈旧，避免误删刚创建的锁
  }
  try {
    const st = await stat(lockPath);
    return Date.now() - st.mtimeMs > 60_000;
  } catch { return false; }
}

export async function acquireRunLock(lockPath: string): Promise<() => Promise<void>> {
  await mkdir(path.dirname(lockPath), { recursive: true });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await mkdir(lockPath);
      await writeFile(path.join(lockPath, 'owner.json'), JSON.stringify({ pid: process.pid, createdAt: Date.now() }), { mode: 0o600 });
      let released = false;
      return async () => {
        if (released) return;
        released = true;
        await rm(lockPath, { recursive: true, force: true });
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'EEXIST') throw err;
      if (await isStaleLock(lockPath)) {
        await rm(lockPath, { recursive: true, force: true });
        continue;
      }
      throw new Error('runner_busy: another run holds the local runner lock (' + lockPath + ')');
    }
  }
  throw new Error('runner_busy: could not acquire local runner lock after stale cleanup');
}
