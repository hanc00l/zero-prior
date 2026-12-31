// 持久自我工作空间（Earned Prior 土壤）纯函数：池名校验与纯动力学 data 描述（零 I/O）。

export const PERSIST_CONTAINER_MOUNT = '/persist';

export function validateMemoryPoolName(name: string): string {
  if (typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(name) || name === '.' || name === '..') {
    throw new Error('invalid memoryPool: ' + String(name) + ' (expected 1-64 chars [A-Za-z0-9._-], must start with alphanumeric)');
  }
  return name;
}

/** 生成 Brief data 行：仅陈述跨会话保留与既有内容来源的物理事实，不含任何用途/记忆方法建议。 */
export function buildPersistenceDataLine(persistEnabled: boolean, baseBody: string): string {
  if (!persistEnabled) return 'data: ' + baseBody;
  const persistenceBody = '持久目录 ' + PERSIST_CONTAINER_MOUNT + ' 跨会话保留；其中若已有内容，均来自前序会话写入（本轮临时工作目录内容不跨会话保留）。';
  // 基础说明为“离线参考资料挂载于 /opt/kb。”时拼接其后，避免重复“未挂载”语义混乱。
  return 'data: ' + persistenceBody + baseBody;
}
