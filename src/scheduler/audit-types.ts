// tsec run 审计器类型定义（host-only 离线分析，绝不修改运行产物或网络状态）。

export type AuditTerminationKind =
  | 'goal_done'
  | 'already_satisfied'
  | 'budget_timeout'
  | 'agent_finished_unsolved'
  | 'agent_error'
  | 'infra_failed';

export type MetadataFindingKind = 'token_pattern' | 'key_pattern' | 'flag_value' | 'sensitive_value';

/** 元数据文件泄漏命中记录：只记文件路径、类型与次数，绝不记录原值。 */
export interface MetadataFinding {
  file: string;
  kind: MetadataFindingKind;
  count: number;
}

/** 单次 attempt 的审计输入（IO 层读取文件与解压轨迹后传给纯函数）。 */
export interface AuditAttemptSource {
  uniqueCode: string;
  attempt: number;
  attemptSummary?: Record<string, unknown> | null;
  manifest?: Record<string, unknown> | null;
  metrics?: Record<string, unknown> | null;
  traceEvents: unknown[];
  traceParseErrors?: number;
  startIso?: string | null;
  endIso?: string | null;
  metadataFindings?: MetadataFinding[];
}

export interface AuditBuildOptions {
  runId?: string;
  modelBaseUrl?: string;
  /** 仅用于输出前的防泄漏兜底检查，绝不写入报告。 */
  sensitiveValues?: string[];
  /** 顶层元数据文件（summary/run-config 等）的命中记录。 */
  extraMetadataFindings?: MetadataFinding[];
  generatedAt?: string;
}

export interface AttemptAudit {
  uniqueCode: string;
  attempt: number;
  startIso: string | null;
  endIso: string | null;
  durationMs: number;
  status: string;
  goalReached: boolean;
  terminationKind: AuditTerminationKind;
  initialCorrect: number;
  finalCorrect: number;
  totalFlagCount: number;
  gainedCorrect: number;
  budgetMinutes: number | null;
  closeOk: boolean;
  leakedEnv: boolean;
  promptPurityClean: boolean;
  modelRequestsAfterGoalDone: number | null;
  steps: number;
  tokens: { totalTokens: number; promptTotal: number; outputTokens: number; cacheReadTokens: number };
  submissions: { total: number; accepted: number; rejected: number; duplicate: number; rateLimited: number; verificationUnavailable: number };
  kb: { mounted: boolean; exclude: string[] };
  timeFactsEnabled: boolean;
  memory: { enabled: boolean; initiallyEmpty: boolean | null; preFileCount: number | null; postFileCount: number | null };
  /** accepted/duplicate 提交值的 SHA-256 前 12 位（只留指纹，不留原值）。 */
  acceptedFlagHashes: string[];
  trace: { eventsCount: number; kbEvents: number; playbookEvents: number; parseErrors: number; requestedEndpoints: string[] };
  boundary: { outsideHttpTargets: string[]; localProcEnvironReads: number; credentialEnvAccess: number; inlineStringUrlsOutsideScopeCount: number };
}

export interface ChallengeAuditSummary {
  uniqueCode: string;
  attemptsRecorded: number;
  solvedByThisRun: boolean;
  attemptsUsed: number;
  initialCorrectAtFirstStart: number | null;
  initialCorrectAtList: number | null;
  finalCorrect: number | null;
  totalTokens: number;
  totalDurationMs: number;
  retryEndpointJaccard: number | null;
}

export interface AuditReport {
  schemaVersion: 1;
  generatedAt: string;
  run: Record<string, unknown>;
  totals: {
    attemptsTotal: number;
    reportedFullySolvedThisRunCount: number | null;
    recomputedSolvedChallenges: number;
    runGainedFlagsTotal: number | null;
    recomputedRunGainedFlagsTotal: number | null;
    sumOfAttemptGainedCorrect: number;
    initialCorrectFirstStartMismatchCount: number;
    totalTokens: number;
    tokensOnSolvedAttempts: number;
    tokensOnUnsolvedAttempts: number;
  };
  security: {
    metadataLeakFileCount: number;
    metadataFindingsByKind: Record<MetadataFindingKind, number>;
    leakedEnvCount: number;
    promptPurityViolationCount: number;
  };
  hardFailures: string[];
  warnings: string[];
  challenges: ChallengeAuditSummary[];
  attempts: AttemptAudit[];
  metadataFindings: MetadataFinding[];
}

export interface AuditRunResult {
  report: AuditReport;
  serialized: string;
}
