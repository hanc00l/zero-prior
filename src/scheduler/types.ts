// tsec 最小系统调度层类型定义（local 与 hosted 共用同一套配置与执行器契约）。

import type { ChallengeInfo } from '../targets/local-lab-protocol.ts';
import type { SlotNetworkSpec } from '../world/firewall.ts';

export interface TsecCapabilities {
  /** 原生 read/write/edit 感官原语（MVP 推荐 true，无 applyPatch）。 */
  fsPrimitives: boolean;
  /** 本轮自身轨迹只读检索 recall（MVP 推荐 true，零外部先验）。 */
  recall: boolean;
}

export interface TsecKnowledgeConfig {
  enabled: boolean;
  /** local=宿主 KB 根目录；hosted=image:/opt/kb（镜像内置，无 root）。 */
  source: string;
  root?: string;
  exclude: string[];
  include?: string[] | null;
}

export interface TsecModelConfig {
  provider: string;
  model: string;
  reasoningEffort: string;
  baseUrl: string;
}

export interface TsecRunConfig {
  runId: string;
  runMode: 'local' | 'hosted';
  slots: number;
  perTaskMinutes: number;
  /** 多 flag 题（totalFlagCount>1）预算倍率（默认 1.5，来自 policy 常量/env）。 */
  multiFlagBudgetMultiplier?: number;
  maxAttempts: number;
  /** local 模式指定自包含独立镜像 tag（镜像内置 Node/DSH/Zero-Prior，不挂载宿主运行时）。 */
  localImage?: string;
  windowMinutes: number;
  closeReserveMinutes: number;
  /** 开题准备预留分钟（默认取 policy 常量）；计入窗口容纳判断。 */
  prepareReserveMinutes?: number;
  readyTimeoutSec: number;
  only: string[];
  exclude: string[];
  rejectDedupe: boolean;
  submitRetryBudgetMs: number;
  capabilities: TsecCapabilities;
  /** 知识库配置：2027-01-02 起默认关闭；显式 --kb / ZP_KB_ENABLED=1 时启用（排除 playbook-tsec）；未启用为 undefined。 */
  knowledge?: TsecKnowledgeConfig;
  /** B2 客观时钟事实开关（默认 false）：开启时写 input/runtime-facts.json 并在 Brief budget 行声明起止 epoch 毫秒事实。 */
  timeFacts?: boolean;
  /** B3 同题跨 attempt 自记忆开关（默认 false）：开启时同题 attempt 间挂载同一自写目录，host 不预置模板，按题隔离。 */
  retryMemory?: boolean;
  model: TsecModelConfig;
  /** 仅内存持有：模型 API key（绝不写入 run-config.json / manifest / stdout）。 */
  modelApiKey: string;
  /** 仅内存持有：平台控制面地址与 token（hosted 启动后立即从 process.env 删除）。 */
  platformBaseUrl: string;
  platformToken: string;
  runRootDir: string;
  /** 供 V2 本地仿真注入执行器时使用的测试标记字段（正式运行不设置）。 */
  depsOverrides?: { skipPurityGate?: boolean };
}

export interface ExecutorInput {
  runId: string;
  uniqueCode: string;
  attempt: number;
  slotIndex: number;
  workspaceDir: string;
  dshHome: string;
  taskRunDir: string;
  brief: string;
  submitUrl: string;
  submitToken: string;
  maxMs: number;
  modelBaseUrl: string;
  modelApiKey: string;
  modelProvider: string;
  modelId: string;
  modelReasoning: string;
  capabilities: TsecCapabilities;
  runMode: 'local' | 'hosted';
  targetEndpoints: string[];
  slotNetwork?: SlotNetworkSpec;
  localImage?: string;
  knowledge?: TsecKnowledgeConfig;
  /** 仅在 retryMemory=true 时传入的宿主机池目录；local 后端挂载到容器 /persist。 */
  persistDir?: string;
  dshBin?: string;
  signal?: AbortSignal;
}

export interface ExecutorResult {
  exitCode: number | null;
  timedOut: boolean;
  error?: string;
  durationMs: number;
}

export type ExecutorFn = (input: ExecutorInput) => Promise<ExecutorResult>;

export interface PlatformClientLike {
  listChallenges(): Promise<ChallengeInfo[]>;
  getChallenge(uniqueCode?: string): Promise<ChallengeInfo>;
  start(uniqueCode?: string): Promise<{
    uniqueCode?: string; status: string; containerAddr: string[]; flagCount?: number;
    attachments?: Array<{ name: string; url?: string }>; downloadUrls?: Record<string, string>;
    success: boolean; httpStatus: number;
  }>;
  close(uniqueCode?: string): Promise<{ uniqueCode?: string; success: boolean; httpStatus: number }>;
  submitFlag(flag: string, uniqueCode?: string): Promise<import('../targets/local-lab-protocol.ts').SubmitResult>;
  downloadAttachment(name: string, destPath: string, options?: { expectedSha256?: string; timeoutMs?: number; auth?: boolean; downloadUrl?: string }): Promise<{ name: string; path: string; size: number; sha256: string }>;
}

export interface SchedulerDeps {
  /** 工厂：为指定题目创建绑定该 uniqueCode 的平台客户端（仅 host/顶层进程内调用）。 */
  createPlatformClient: (uniqueCode: string) => PlatformClientLike;
  /** 外层调度器自身用于拉题单的平台客户端（不绑定特定题也可调用 listChallenges）。 */
  listClient: Pick<PlatformClientLike, 'listChallenges'>;
  executor: ExecutorFn;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export type AttemptStatus = 'completed' | 'timeout' | 'infra_failed' | 'already_satisfied' | 'error';

/** 显式终止原因（C-3 增量，向后兼容可选）：消除 status=completed 但 goalReached=false 的歧义。 */
export type AttemptTerminationReason =
  | 'goal_done'
  | 'already_satisfied'
  | 'budget_timeout'
  | 'agent_finished_unsolved'
  | 'agent_error'
  | 'infra_failed';

export interface AttemptOutcome {
  uniqueCode: string;
  attempt: number;
  slotIndex: number;
  status: AttemptStatus;
  terminationReason?: AttemptTerminationReason;
  goalReached: boolean;
  totalFlagCount: number;
  initialCorrect: number;
  finalCorrect: number;
  gainedCorrect: number;
  durationMs: number;
  closeOk: boolean;
  leakedEnv: boolean;
  metricsValid: boolean | null;
  modelRequestsAfterGoalDone: number | null;
  promptPurityClean: boolean | null;
  error?: string;
  runDir: string;
}

export interface TsecRunSummary {
  runId: string;
  runMode: 'local' | 'hosted';
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  stoppedReason: 'queue_exhausted' | 'window_reached' | 'auth_fail_closed' | 'platform_unreachable' | 'platform_circuit_breaker';
  config: Record<string, unknown>;
  totals: {
    poolSize: number;
    skippedCompletedCount: number;
    finishedChallengeCount: number;
    fullySolvedThisRunCount: number;
    fullySolvedAtEndByPlatformCount: number;
    gainedFlagsTotal: number;
    leakedEnvCount: number;
    attemptsTotal: number;
    promptPurityViolations: number;
  };
  skippedCompleted: string[];
  challenges: Record<string, {
    initialCorrectAtFirstStart: number;
    /** 拉题单时刻平台账本快照（C-2 增量可选字段）。 */
    initialCorrectAtList?: number;
    finalCorrect: number;
    totalFlagCount: number;
    attemptsUsed: number;
    solvedByThisRun: boolean;
  }>;
  attempts: AttemptOutcome[];
  /** 因剩余窗口不足以容纳本题完整预算而未尝试的题号（诚实记录不冒称已跑）。 */
  notAttemptedWindowSkipped?: string[];
  /** 有重试资格但因剩余窗口放不下完整预算而未进入新波次的题号（C-1 增量可选字段）。 */
  windowSkippedRetryCodes?: string[];
}
