import { sha256Text, type PriorLedgerEntry } from '../contract/run-config.ts';

// manifest 纯函数构建：保证契约字段齐全、scopeHash 可由 scope 独立复算。

export interface ScopeObject {
  allowTcpEndpoints: string[];
  denyAllOtherEgress: true;
}

export function buildScopeObject(endpoints: readonly string[]): ScopeObject {
  const uniq = Array.from(new Set(endpoints)).sort();
  return { allowTcpEndpoints: uniq, denyAllOtherEgress: true };
}

export function scopeHashOf(scope: ScopeObject): string {
  return sha256Text(JSON.stringify(scope));
}

export interface ManifestCoreInput {
  runId: string;
  startedAt: number;
  prompt: string;
  goalFlags: number;
  scope: ScopeObject;
  model: { provider: string; model: string; reasoningEffort: string; baseUrl: string } & Record<string, unknown>;
  delegation: string;
  arm: string | null;
  paradigm: string | null;
  ledger: { initialCorrectFlagCount: number | null; allowDirtyLedger: boolean };
  image: string;
  nodeVersion: string;
  dshVersion: string | null;
  kb: { source: string | undefined; exclude: string[]; include?: string[] | null; treeHash?: string | null; containerMount?: string };
  runConfig: { file: string; sha256: string };
  evaluator: { kind: string; sha256: string | null };
  gtSha256: string | null;
  priorLedger: PriorLedgerEntry[];
  lifecycleMs: { provisionMs: number | null; agentProcessMs: number | null; teardownMs: number | null; totalRunnerMs: number };
  priorAudit: Record<string, unknown>;
  contractExemption: string | null;
  patchSha256?: string;
  hygiene?: { freshDshHomeBeforeRun: boolean; sessionFileCountInRun: number | null };
  gateway?: { rejectDedupe: boolean };
  capabilities?: { bridge: string; recall: boolean; fsPrimitives: boolean };
  promptPurity?: unknown;
  memory?: unknown;
}

export function buildManifestCore(input: ManifestCoreInput): Record<string, unknown> {
  return {
    runId: input.runId,
    createdAt: new Date(input.startedAt).toISOString(),
    intent: { goalFlags: input.goalFlags, brief: input.prompt, briefSha256: sha256Text(input.prompt) },
    scope: input.scope,
    scopeHash: scopeHashOf(input.scope),
    runConfig: input.runConfig,
    evaluator: input.evaluator,
    gtSha256: input.gtSha256,
    model: { ...input.model, priorAuditModelConfig: input.priorAudit.modelConfig ?? null },
    dshVersion: input.dshVersion,
    delegation: input.delegation,
    experiment: { arm: input.arm, paradigm: input.paradigm },
    contractExemption: input.contractExemption,
    priorLedger: input.priorLedger,
    ledger: input.ledger,
    patchSha256: input.patchSha256 ?? null,
    image: input.image,
    nodeVersion: input.nodeVersion,
    kb: {
      source: input.kb.source, exclude: input.kb.exclude, include: input.kb.include ?? null,
      treeHash: input.kb.treeHash ?? null, containerMount: input.kb.containerMount ?? '/opt/kb',
    },
    lifecycleMs: input.lifecycleMs,
    hygiene: input.hygiene ?? null,
    priorAudit: input.priorAudit,
    gateway: input.gateway ?? { rejectDedupe: true },
    capabilities: input.capabilities ?? { bridge: 'off', recall: false, fsPrimitives: false },
    promptPurity: input.promptPurity ?? null,
    memory: input.memory ?? null,
  };
}
