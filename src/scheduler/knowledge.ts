// tsec 知识库保留与挂载配置：默认保留通用 KB（内置排除 playbook-tsec）。
// local：从宿主机 KB 根目录按条目只读挂载到 /opt/kb；hosted：使用镜像内置 /opt/kb（构建期过滤）。

import { existsSync, readdirSync } from 'node:fs';
import { buildKbMountArgs, DEFAULT_EXCLUDED_KB_ENTRIES } from '../world/kb-mounts.ts';
import type { TsecKnowledgeConfig } from './types.ts';

export const DEFAULT_TSEC_KB_ROOT = '/opt/kb/kb-resource-dist';
export const DEFAULT_TSEC_KB_CONTAINER_ROOT = '/opt/kb';

export interface ParsedKnowledgeOptions {
  disabled: boolean;
  root?: string;
  exclude: string[];
  include?: string[];
}

function argValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
}

function parseCsv(raw: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(/[,\n]+/)) {
    const item = part.trim();
    if (item && !seen.has(item)) { seen.add(item); out.push(item); }
  }
  return out;
}

/** 解析 KB 选项：CLI > 环境变量；默认保留 KB（未禁用）。 */
export function parseKnowledgeOptions(argv: string[], env: Record<string, string | undefined> = {}): ParsedKnowledgeOptions {
  const disabled = argv.includes('--no-kb') || env.ZP_KB_DISABLED === '1';
  const root = argValue(argv, '--kb-root') ?? env.ZP_KB_ROOT;
  const includeRaw = argValue(argv, '--kb-include') ?? env.ZP_KB_INCLUDE;
  const excludeRaw = argValue(argv, '--kb-exclude') ?? env.ZP_KB_EXCLUDE;
  return {
    disabled,
    ...(root ? { root } : {}),
    exclude: excludeRaw !== undefined ? parseCsv(excludeRaw) : [],
    ...(includeRaw !== undefined ? { include: parseCsv(includeRaw) } : {}),
  };
}

/** local：解析宿主 KB 根目录；默认挂载除内置排除项外的全部条目；目录不可用时 fail-fast（用 --no-kb 显式关闭）。 */
export function resolveLocalKnowledge(options: ParsedKnowledgeOptions, defaultRoot = DEFAULT_TSEC_KB_ROOT): TsecKnowledgeConfig | undefined {
  if (options.disabled) return undefined;
  const root = options.root ?? defaultRoot;
  let args: string[];
  try {
    args = buildKbMountArgs({ kbRoot: root, exclude: options.exclude, include: options.include, containerRoot: DEFAULT_TSEC_KB_CONTAINER_ROOT });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    throw new Error(`KB root unavailable: ${root}: ${msg}（如确需零 KB 对照，显式传 --no-kb）`);
  }
  if (args.length === 0) return undefined;
  const exclude = [...new Set([...DEFAULT_EXCLUDED_KB_ENTRIES, ...options.exclude])];
  return { enabled: true, source: root, root, exclude, include: options.include ?? null };
}

/** hosted：KB 固定烘入镜像 /opt/kb；含 playbook-tsec 或镜像无 KB 时如实处理；不接受 local 挂载选项。 */
export function resolveHostedKnowledge(options: ParsedKnowledgeOptions, hostedRoot = DEFAULT_TSEC_KB_CONTAINER_ROOT): TsecKnowledgeConfig | undefined {
  if (options.disabled) throw new Error('hosted KB is baked into the image; --no-kb/--kb-disable is not supported in hosted mode');
  if (options.root !== undefined || options.include !== undefined || options.exclude.length > 0) {
    throw new Error('hosted KB is fixed at image build time; local KB options (--kb-root/--kb-include/--kb-exclude) are not supported in hosted mode');
  }
  if (!existsSync(hostedRoot)) return undefined;
  const entries = readdirSync(hostedRoot, { withFileTypes: true }).map((entry) => entry.name);
  if (entries.includes('playbook-tsec')) throw new Error('hosted KB contains forbidden entry: playbook-tsec');
  if (entries.length === 0) return undefined;
  return { enabled: true, source: 'image:' + hostedRoot, exclude: [...DEFAULT_EXCLUDED_KB_ENTRIES], include: null };
}

/** local Docker 挂载参数：仅实际启用了宿主根目录的 KB 才生成挂载。 */
export function tsecKbMountArgs(config: TsecKnowledgeConfig | undefined, containerRoot = DEFAULT_TSEC_KB_CONTAINER_ROOT): string[] {
  if (!config?.enabled || !config.root) return [];
  return buildKbMountArgs({ kbRoot: config.root, exclude: config.exclude, include: config.include ?? undefined, containerRoot });
}

/** manifest/run-config 的 kb 事实记录：包含是否挂载、来源、排除/包含与容器内挂载点。 */
export function kbManifestInfo(config: TsecKnowledgeConfig | undefined): { mounted: boolean; source: string | null; containerMount: string; exclude: string[]; include: string[] | null } {
  return {
    mounted: config?.enabled === true,
    source: config?.enabled === true ? config.source : null,
    containerMount: DEFAULT_TSEC_KB_CONTAINER_ROOT,
    exclude: config?.exclude ? [...config.exclude] : [...DEFAULT_EXCLUDED_KB_ENTRIES],
    include: config?.include ?? null,
  };
}
