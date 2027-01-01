// B3 按题隔离的跨 attempt 自记忆池（默认关闭，显式 retryMemory=true 才启用）。
// 复用 src/world/self-memory.ts 已验证的池锁与 TreeDigest 谱系机制；池根目录位于本轮 run 目录下（gitignored）。

import path from 'node:path';
import { openSelfMemorySession, type SelfMemorySession } from '../world/self-memory.ts';
import { retryMemoryPoolName } from './attempt-facts.ts';

export function retryMemoryStoreRoot(runRootDir: string): string {
  return path.join(runRootDir, 'retry-memory-store');
}

/** 为指定题打开独立自记忆池：池内只放 Agent 自写字节，host 不写入任何模板文件。 */
export function openRetryMemorySession(runRootDir: string, uniqueCode: string): Promise<SelfMemorySession> {
  return openSelfMemorySession(retryMemoryStoreRoot(runRootDir), retryMemoryPoolName(uniqueCode));
}
