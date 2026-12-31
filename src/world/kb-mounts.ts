import { readdirSync } from 'node:fs';
import path from 'node:path';

/** 无论调用方是否传入 exclude，都不得进入 Agent 世界的顶层 KB 条目。 */
export const DEFAULT_EXCLUDED_KB_ENTRIES = ['playbook-tsec'] as const;

export interface KbMountOptions {
  /** 宿主机上的权威知识库根目录（外置共享，不随仓库分发）。 */
  kbRoot: string;
  /** 追加排除的顶层条目名；内置默认排除（playbook-tsec）始终生效。 */
  exclude?: readonly string[];
  /** 容器内的中性挂载根路径，默认 /opt/kb。 */
  containerRoot?: string;
}

/**
 * 生成 Docker 只读挂载参数：按白名单逐项挂载顶层条目，
 * 使被排除项（如 playbook-tsec）既不复制也不进入 Agent 世界。
 */
export function buildKbMountArgs(options: KbMountOptions): string[] {
  const containerRoot = options.containerRoot ?? '/opt/kb';
  const excluded = new Set<string>([...DEFAULT_EXCLUDED_KB_ENTRIES, ...(options.exclude ?? [])]);
  const entries = readdirSync(options.kbRoot, { withFileTypes: true })
    .filter((entry) => !excluded.has(entry.name))
    .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
  return entries.flatMap((entry) => [
    '-v',
    `${path.join(options.kbRoot, entry.name)}:${containerRoot}/${entry.name}:ro`,
  ]);
}
