import { createHash } from 'node:crypto';
import type { LocalLabConfig } from './types.ts';

// L3 配置：目标配置与 RunConfig 纯合并、生效 RunConfig 构建与哈希（零 I/O）。

export interface TargetConfigFile {
  target: LocalLabConfig['target'];
  knowledge?: LocalLabConfig['knowledge'];
  network?: LocalLabConfig['network'];
  notes?: string;
}

export interface RunConfigFile {
  runId: string;
  model: NonNullable<LocalLabConfig['model']>;
  delegation?: LocalLabConfig['delegation'];
  notes?: string;
}

export type PriorKind = 'I' | 'V' | 'C' | 'D';
export interface PriorLedgerEntry {
  kind: PriorKind;
  summary: string;
}

export function isPriorLedger(value: unknown): value is PriorLedgerEntry[] {
  return Array.isArray(value) && value.every((e) =>
    typeof e === 'object' && e !== null &&
    ['I', 'V', 'C', 'D'].includes((e as { kind?: unknown }).kind as string) &&
    typeof (e as { summary?: unknown }).summary === 'string' && (e as { summary: string }).summary.length > 0);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function sha256Text(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function mergeLocalLabRunConfig(target: TargetConfigFile, run: RunConfigFile): LocalLabConfig {
  if (!isRecord(target)) throw new Error('invalid target config');
  if (!isRecord(target.target)) throw new Error('target config missing target');
  if (!isRecord(run)) throw new Error('invalid run config');
  if (!isRecord(run.model)) throw new Error('run config missing model');
  const notes = [target.notes, run.notes]
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .join('\n');
  return {
    target: target.target,
    model: run.model,
    knowledge: target.knowledge,
    network: target.network,
    delegation: run.delegation,
    notes: notes || undefined,
  };
}

export interface EffectiveRunConfigInput {
  runId: string;
  runMode: string;
  delegation: 'off' | 'tool-only';
  goalFlags: number;
  budgetMs: number;
  hardTimeoutMs: number;
  arm: string;
  mode: string;
  networkAllow: string[];
  oracleKind: string;
  rejectDedupe?: boolean;
  capabilities?: { bridge: boolean; recall: boolean; fsPrimitives: boolean };
  memoryPool?: string | null;
}

export interface EffectiveRunConfig {
  schemaVersion: '1.2';
  runId: string;
  runMode: string;
  model: { provider: string; model: string; reasoningEffort: string; baseUrl: string };
  delegation: 'off' | 'tool-only';
  goalFlags: number;
  budgetMs: number;
  hardTimeoutMs: number;
  arm: string;
  mode: string;
  knowledge: { exclude: string[]; include: string[] | null; treeHash: string | null };
  networkPolicy: { allow: string[]; internet: boolean; search: boolean };
  oracleKind: string;
  rejectDedupe: boolean;
  capabilities: { bridge: boolean; recall: boolean; fsPrimitives: boolean };
  memory: { pool: string | null; containerMount: string };
}

/** 生成落盘的每轮 run-config.json 内容；绝不包含任何凭据值。 */
export function buildEffectiveRunConfig(config: LocalLabConfig, input: EffectiveRunConfigInput): EffectiveRunConfig {
  const m = config.model ?? {};
  const kb = config.knowledge;
  const net = config.network ?? {};
  return {
    schemaVersion: '1.2',
    runId: input.runId,
    runMode: input.runMode,
    model: {
      provider: m.provider ?? 'deepseek-official',
      model: m.model ?? 'deepseek-flash',
      reasoningEffort: m.reasoningEffort ?? 'high',
      baseUrl: m.baseUrl ?? 'https://api.deepseek.com/anthropic',
    },
    delegation: input.delegation,
    goalFlags: input.goalFlags,
    budgetMs: input.budgetMs,
    hardTimeoutMs: input.hardTimeoutMs,
    arm: input.arm,
    mode: input.mode,
    knowledge: {
      exclude: Array.isArray(kb?.exclude) ? [...kb.exclude] : ['playbook-tsec'],
      include: kb?.include ? [...kb.include] : null,
      treeHash: kb?.treeHash ?? null,
    },
    networkPolicy: {
      allow: [...input.networkAllow],
      internet: net.internet === true,
      search: net.search === true,
    },
    oracleKind: input.oracleKind,
    rejectDedupe: input.rejectDedupe ?? true,
    capabilities: input.capabilities ?? { bridge: false, recall: false, fsPrimitives: false },
    memory: { pool: input.memoryPool ?? null, containerMount: '/persist' },
  };
}
