// B2 客观时钟事实与 B3 按题重试自记忆的纯函数辅助（只陈述客观事实，绝不写任何策略建议或方法词）。

import { validateMemoryPoolName, PERSIST_CONTAINER_MOUNT } from '../contract/persistence.ts';

export const RUNTIME_FACTS_REL_PATH = 'input/runtime-facts.json';
export const RUNTIME_FACTS_CONTAINER_PATH = RUNTIME_FACTS_REL_PATH;
export { PERSIST_CONTAINER_MOUNT };

export interface RuntimeFactsPayload {
  startedAtEpochMs: number;
  deadlineAtEpochMs: number;
  budgetMinutes: number;
}

/** 纯函数：构造只含 3 个数值字段的起止时间事实载荷。 */
export function buildRuntimeFactsPayload(startedAtEpochMs: number, deadlineAtEpochMs: number, budgetMinutes: number): RuntimeFactsPayload {
  if (!Number.isFinite(startedAtEpochMs) || !Number.isFinite(deadlineAtEpochMs) || deadlineAtEpochMs <= startedAtEpochMs) {
    throw new Error('invalid runtime facts time range');
  }
  if (!Number.isFinite(budgetMinutes) || budgetMinutes <= 0) throw new Error('invalid runtime facts budgetMinutes');
  return { startedAtEpochMs, deadlineAtEpochMs, budgetMinutes };
}

/** Brief budget 行追加的客观时间事实说明（只有时间与文件路径事实，不含任何行动建议）。 */
export function formatTimeFactsBudgetNote(p: { startedAtEpochMs: number; deadlineAtEpochMs: number }): string {
  return ' 本题开始时间 epoch 毫秒为 ' + String(p.startedAtEpochMs) + '，截止时间 epoch 毫秒为 ' + String(p.deadlineAtEpochMs)
    + '，相同起止数值记录于工作目录 ' + RUNTIME_FACTS_REL_PATH + '。';
}

/** 由题号派生合法且稳定的池名（仅 1–64 字符 [A-Za-z0-9._-]，首字符字母数字）。 */
export function retryMemoryPoolName(uniqueCode: string): string {
  const cleaned = uniqueCode.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^[^A-Za-z0-9]+/, '').slice(0, 64);
  if (!cleaned) throw new Error('cannot derive retry memory pool name from uniqueCode');
  return validateMemoryPoolName(cleaned);
}

/** Brief data 行追加的持久目录物理保留事实（不含如何记笔记/记忆方法的教导）。 */
export function formatRetryMemoryDataFact(containerPath: string): string {
  return '本题持久目录 ' + containerPath + ' 在本题后续尝试中保留；其中若已有内容，均来自本题前序尝试写入（临时工作目录内容不跨尝试保留）。';
}
