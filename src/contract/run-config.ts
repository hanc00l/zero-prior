import type { Phase0Config } from '../targets/local-lab-protocol.ts';

// L3 配置拆分（P2-M2 前收敛）：目标/KB/网络归 configs/targets，模型/委派归 configs/runs。
// 本模块是纯函数（零 I/O）：只做合并与最小字段校验，文件读取在 src/world/config.ts。

export interface TargetConfigFile {
  target: Phase0Config['target'];
  knowledge?: Phase0Config['knowledge'];
  network?: Phase0Config['network'];
  notes?: string;
}

export interface RunConfigFile {
  runId: string;
  model: NonNullable<Phase0Config['model']>;
  delegation?: Phase0Config['delegation'];
  notes?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 合并目标配置与 RunConfig；缺少 target/model 时抛错（不静默回退）。 */
export function mergeLocalLabRunConfig(target: TargetConfigFile, run: RunConfigFile): Phase0Config {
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
