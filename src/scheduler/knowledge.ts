// tsec 知识库配置：2027-01-02 用户确认起**默认关闭 KB**，需要时显式 --kb / ZP_KB_ENABLED=1 再启用（内置排除 playbook-tsec）。
// local：启用时从宿主机 KB 根目录按条目只读挂载到 /opt/kb；hosted：启用时使用镜像内置 /opt/kb（构建期过滤）。

import { existsSync, readdirSync } from 'node:fs';
import { buildKbMountArgs, DEFAULT_EXCLUDED_KB_ENTRIES } from '../world/kb-mounts.ts';
import type { TsecKnowledgeConfig } from './types.ts';

export const DEFAULT_TSEC_KB_ROOT = '/opt/kb/kb-resource-dist';
export const DEFAULT_TSEC_KB_CONTAINER_ROOT = '/opt/kb';

export interface ParsedKnowledgeOptions {
  disabled: boolean;
  /** on=显式启用；off=显式关闭（--no-kb / ZP_KB_DISABLED）；default=未指定（默认关闭，供 hosted 区分镜像一致性）。 */
  explicit: 'on' | 'off' | 'default';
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

function envFlagOn(raw: string | undefined): boolean {
  if (raw === undefined) return false;
  const v = raw.trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'on' || v === 'yes';
}

/**
 * 解析 KB 选项：CLI > 环境变量；2027-01-02 用户确认起**默认关闭 KB**，需要时显式 `--kb`（或 `ZP_KB_ENABLED=1`）启用。
 * 优先级：`--no-kb` > `--kb` > `ZP_KB_DISABLED` > `ZP_KB_ENABLED` > 默认关闭；
 * `--kb-root/--kb-include/--kb-exclude` 等范围参数不隐式启用。
 */
export function parseKnowledgeOptions(argv: string[], env: Record<string, string | undefined> = {}): ParsedKnowledgeOptions {
  const cliOff = argv.includes('--no-kb');
  const cliOn = argv.includes('--kb');
  const envOff = envFlagOn(env.ZP_KB_DISABLED);
  const envOn = envFlagOn(env.ZP_KB_ENABLED);
  let disabled: boolean;
  let explicit: ParsedKnowledgeOptions['explicit'];
  if (cliOff) { disabled = true; explicit = 'off'; }
  else if (cliOn) { disabled = false; explicit = 'on'; }
  else if (envOff) { disabled = true; explicit = 'off'; }
  else if (envOn) { disabled = false; explicit = 'on'; }
  else { disabled = true; explicit = 'default'; }
  const root = argValue(argv, '--kb-root') ?? env.ZP_KB_ROOT;
  const includeRaw = argValue(argv, '--kb-include') ?? env.ZP_KB_INCLUDE;
  const excludeRaw = argValue(argv, '--kb-exclude') ?? env.ZP_KB_EXCLUDE;
  return {
    disabled,
    explicit,
    ...(root ? { root } : {}),
    exclude: excludeRaw !== undefined ? parseCsv(excludeRaw) : [],
    ...(includeRaw !== undefined ? { include: parseCsv(includeRaw) } : {}),
  };
}

/** local：默认不挂载；显式 --kb 才挂载除内置排除项外的全部条目；启用后目录不可用时 fail-fast。 */
export function resolveLocalKnowledge(options: ParsedKnowledgeOptions, defaultRoot = DEFAULT_TSEC_KB_ROOT): TsecKnowledgeConfig | undefined {
  if (options.disabled) return undefined;
  const root = options.root ?? defaultRoot;
  let args: string[];
  try {
    args = buildKbMountArgs({ kbRoot: root, exclude: options.exclude, include: options.include, containerRoot: DEFAULT_TSEC_KB_CONTAINER_ROOT });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    throw new Error(`KB root unavailable: ${root}: ${msg}（默认不挂载 KB；如确需启用，显式传 --kb 并检查 --kb-root）`);
  }
  if (args.length === 0) return undefined;
  const exclude = [...new Set([...DEFAULT_EXCLUDED_KB_ENTRIES, ...options.exclude])];
  return { enabled: true, source: root, root, exclude, include: options.include ?? null };
}

/**
 * hosted：KB 必须在镜像构建期烘入 /opt/kb，运行期不能挂载；默认关闭。
 * - 显式 `--kb`：镜像存在 KB 且无 playbook-tsec 时才启用；镜像无 KB 则 fail-closed。
 * - 默认关闭/`--no-kb`：镜像若仍烘入 KB 则 fail-closed（提示重建无 KB 镜像或传 --kb），避免 manifest 与容器实际不符。
 * - 不接受 local 挂载范围选项。
 */
export function resolveHostedKnowledge(options: ParsedKnowledgeOptions, hostedRoot = DEFAULT_TSEC_KB_CONTAINER_ROOT): TsecKnowledgeConfig | undefined {
  if (options.root !== undefined || options.include !== undefined || options.exclude.length > 0) {
    throw new Error('hosted KB is fixed at image build time; local KB options (--kb-root/--kb-include/--kb-exclude) are not supported in hosted mode');
  }
  const exists = existsSync(hostedRoot);
  const entries = exists ? readdirSync(hostedRoot, { withFileTypes: true }).map((entry) => entry.name) : [];
  if (entries.includes('playbook-tsec')) throw new Error('hosted KB contains forbidden entry: playbook-tsec');
  if (!options.disabled) {
    if (!exists || entries.length === 0) throw new Error('hosted KB explicitly enabled (--kb) but image has no KB at ' + hostedRoot);
    return { enabled: true, source: 'image:' + hostedRoot, exclude: [...DEFAULT_EXCLUDED_KB_ENTRIES], include: null };
  }
  if (exists && entries.length > 0) {
    throw new Error('hosted image contains baked KB but KB is disabled by default; rebuild image without KB or pass --kb to enable');
  }
  return undefined;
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
