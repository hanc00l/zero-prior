// 第二轮单 token 分半对照的预注册冻结工具（纯离线，不联网、不改平台状态）。
// 用法：node scripts/prepare-b-split.ts --codes 'q1,q2,...' --seed '<冻结种子>' --experiment B1|B2|B3 [--out <path>]

import { writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assignDeterministicSplit, parseCodeList } from '../src/scheduler/core.ts';

export interface SplitPlan {
  experiment: string;
  seed: string;
  groupA: string[];
  groupB: string[];
  armAssignment: { groupA: string; groupB: string };
  assignmentSha256: string;
}

/** 纯函数：由题号池、冻结种子与实验编号生成分组与臂映射，并给出 SHA-256 指纹用于开跑前冻结。 */
export function prepareSplitPlan(codes: readonly string[], seed: string, experiment: string): SplitPlan {
  const cleanCodes = codes.map((s) => s.trim()).filter(Boolean);
  if (new Set(cleanCodes).size < 2) throw new Error('pre-split requires at least 2 distinct codes (至少 2 个不同题号)');
  const exp = experiment.trim().toUpperCase();
  const { groupA, groupB } = assignDeterministicSplit(cleanCodes, seed + ':' + exp);
  // 不同实验默认固定臂映射约定（只作预注册标签，实际运行命令以 runbook/协议参数为准）。
  const labelMap: Record<string, { groupA: string; groupB: string }> = {
    B1: { groupA: 'kb_default', groupB: 'no_kb (--no-kb)' },
    B2: { groupA: 'time_facts_off (baseline)', groupB: 'time_facts_on (--time-facts)' },
    B3: { groupA: 'fresh_retry (baseline retryMemory=false)', groupB: 'retry_memory (--retry-memory)' },
  };
  const armAssignment = labelMap[exp] ?? { groupA: 'arm_control', groupB: 'arm_experimental' };
  const canonical = JSON.stringify({ experiment: exp, seed, groupA, groupB, armAssignment });
  return {
    experiment: exp, seed, groupA, groupB, armAssignment,
    assignmentSha256: createHash('sha256').update(canonical, 'utf8').digest('hex'),
  };
}

function argValue(argv: string[], flag: string): string | undefined {
  const i = argv.indexOf(flag);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined;
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  try {
    const codes = parseCodeList(argValue(argv, '--codes') ?? '');
    const seed = argValue(argv, '--seed') ?? '';
    const exp = argValue(argv, '--experiment') ?? '';
    if (!seed || !exp || codes.length < 2) throw new Error('usage: node scripts/prepare-b-split.ts --codes <a,b,...> --seed <seed> --experiment B1|B2|B3 [--out <path>]');
    const plan = prepareSplitPlan(codes, seed, exp);
    const text = JSON.stringify(plan, null, 2) + '\n';
    const out = argValue(argv, '--out');
    if (out) {
      const abs = path.resolve(out);
      if (!abs.startsWith('/tmp/') && !abs.startsWith('/var/tmp/') && !abs.includes('/runs/')) throw new Error('--out must be under runs/, /tmp or /var/tmp');
      await writeFile(abs, text, { mode: 0o600 });
    }
    process.stdout.write(text);
    return 0;
  } catch (err) {
    process.stderr.write((err instanceof Error ? err.message : String(err)) + '\n');
    return 1;
  }
}

const isDirect = process.argv[1] ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) : false;
if (isDirect) main().then((code) => process.exit(code));
