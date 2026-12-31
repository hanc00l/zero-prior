import { mkdir, readdir, readFile, chmod } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { validateMemoryPoolName, PERSIST_CONTAINER_MOUNT } from '../contract/persistence.ts';
import { acquireRunLock } from './run-lock.ts';

// 持久自我工作空间文件机制：跨会话保留、按池隔离、池级互斥锁、内容指纹谱系。
// 纯度原则：池目录内只放 Agent 自己写的字节；host 的锁文件与 lineage 记录全部外置，绝不往土壤里写任何 host 文件。

export interface TreeDigest {
  sha256: string;
  fileCount: number;
  totalBytes: number;
  symlinkCount: number;
  exists: boolean;
}

interface FileEntry {
  rel: string;
  full: string;
  isSymlink: boolean;
}

async function collectFiles(root: string, current: string, out: FileEntry[]): Promise<void> {
  const entries = await readdir(current, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(current, e.name);
    const rel = path.relative(root, full).split(path.sep).join('/');
    if (e.isSymbolicLink()) out.push({ rel, full, isSymlink: true });
    else if (e.isDirectory()) await collectFiles(root, full, out);
    else if (e.isFile()) out.push({ rel, full, isSymlink: false });
  }
}

export async function computeTreeDigest(rootDir: string): Promise<TreeDigest> {
  let exists = true;
  try { await readdir(rootDir); } catch { exists = false; }
  if (!exists) return { sha256: createHash('sha256').update('empty').digest('hex'), fileCount: 0, totalBytes: 0, symlinkCount: 0, exists: false };
  const files: FileEntry[] = [];
  await collectFiles(rootDir, rootDir, files);
  files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  const rootHash = createHash('sha256');
  let fileCount = 0, totalBytes = 0, symlinkCount = 0;
  for (const f of files) {
    if (f.isSymlink) {
      // 只记录符号链接存在性与名称，绝不跟随链接读取外部目标内容。
      symlinkCount += 1;
      rootHash.update('L:' + f.rel + '\n', 'utf8');
      continue;
    }
    const buf = await readFile(f.full);
    const fileSha = createHash('sha256').update(buf).digest('hex');
    rootHash.update('F:' + f.rel + '\0' + fileSha + '\n', 'utf8');
    fileCount += 1;
    totalBytes += buf.length;
  }
  return { sha256: rootHash.digest('hex'), fileCount, totalBytes, symlinkCount, exists: true };
}

export interface SelfMemorySession {
  pool: string;
  hostDir: string;
  containerMount: string;
  initiallyEmpty: boolean;
  pre: TreeDigest;
  finish: () => Promise<{ post: TreeDigest }>;
}

export async function openSelfMemorySession(hostStateRoot: string, poolName: string): Promise<SelfMemorySession> {
  const pool = validateMemoryPoolName(poolName);
  const lockDir = path.join(hostStateRoot, '.locks');
  const releaseLock = await acquireRunLock(path.join(lockDir, 'self-memory-' + pool + '.lock')).catch((err: unknown) => {
    throw new Error('self_memory_busy: pool ' + pool + ' is locked (' + (err instanceof Error ? err.message : String(err)) + ')');
  });
  try {
    const hostDir = path.join(hostStateRoot, 'self-workspace', pool);
    await mkdir(hostDir, { recursive: true, mode: 0o700 });
    await chmod(hostDir, 0o700);
    const pre = await computeTreeDigest(hostDir);
    const initiallyEmpty = pre.fileCount === 0 && pre.symlinkCount === 0;
    let finished: { post: TreeDigest } | null = null;
    return {
      pool, hostDir, containerMount: PERSIST_CONTAINER_MOUNT, initiallyEmpty, pre,
      finish: async () => {
        if (finished) return finished;
        try {
          const post = await computeTreeDigest(hostDir);
          finished = { post };
          return finished;
        } finally {
          await releaseLock();
        }
      },
    };
  } catch (err) {
    await releaseLock();
    throw err;
  }
}
