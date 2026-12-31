import { readdirSync } from 'node:fs';
import path from 'node:path';

/** 无论调用方是否传入 exclude/include，都不得进入 Agent 世界的顶层 KB 条目。 */
export const DEFAULT_EXCLUDED_KB_ENTRIES = ['playbook-tsec'] as const;

export interface KbMountOptions {
  kbRoot: string;
  /** 追加排除的顶层条目名；内置默认排除（playbook-tsec）始终生效。 */
  exclude?: readonly string[];
  /** 可选显式包含白名单：指定时只挂载白名单中的条目（范式 I 纯化；空数组 = 零挂载）。 */
  include?: readonly string[];
  containerRoot?: string;
}

export function buildKbMountArgs(options: KbMountOptions): string[] {
  const containerRoot = options.containerRoot ?? '/opt/kb';
  const excluded = new Set<string>([...DEFAULT_EXCLUDED_KB_ENTRIES, ...(options.exclude ?? [])]);
  const included = options.include !== undefined ? new Set<string>(options.include) : null;
  const entries = readdirSync(options.kbRoot, { withFileTypes: true })
    .filter((entry) => !excluded.has(entry.name) && (included === null || included.has(entry.name)))
    .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
  return entries.flatMap((entry) => [
    '-v',
    `${path.join(options.kbRoot, entry.name)}:${containerRoot}/${entry.name}:ro`,
  ]);
}
