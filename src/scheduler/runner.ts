// tsec 外层极简确定性调度循环：固定槽位池 + 严格波次 fresh 重试 + 窗口/凭据熔断。
// 无数据库、无 LLM Planner、无难度标签；只负责任务派发、超时收割与环境释放。

import path from 'node:path';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import type { ChallengeInfo } from '../targets/local-lab-protocol.ts';
import { selectInitialPool, validateRunConfig, shouldStopDispatch } from './core.ts';
import { taskBudgetMinutes, pickNextDispatchableIndex, canFitBudgetInWindow, TSEC_POLICY_DEFAULTS } from './policy.ts';
import { kbManifestInfo } from './knowledge.ts';
import { runSingleAttempt } from './attempt.ts';
import type { AttemptOutcome, SchedulerDeps, TsecRunSummary, TsecRunConfig } from './types.ts';

export const AUTH_FAIL_CLOSED_THRESHOLD = 5;

interface LedgerTrack {
  attemptsUsed: number;
  initialCorrectAtList: number;
  initialCorrectAtFirstStart: number;
  finalCorrect: number;
  totalFlagCount: number;
  solvedByThisRun: boolean;
}

function sanitizeConfigForDisk(config: TsecRunConfig): Record<string, unknown> {
  return {
    runId: config.runId, runMode: config.runMode, slots: config.slots,
    perTaskMinutes: config.perTaskMinutes,
    multiFlagBudgetMultiplier: config.multiFlagBudgetMultiplier ?? TSEC_POLICY_DEFAULTS.multiFlagBudgetMultiplier,
    maxAttempts: config.maxAttempts,
    windowMinutes: config.windowMinutes, closeReserveMinutes: config.closeReserveMinutes,
    prepareReserveMinutes: config.prepareReserveMinutes ?? TSEC_POLICY_DEFAULTS.prepareReserveMinutes,
    readyTimeoutSec: config.readyTimeoutSec, only: config.only, exclude: config.exclude,
    localImage: config.localImage ?? null,
    rejectDedupe: config.rejectDedupe, submitRetryBudgetMs: config.submitRetryBudgetMs,
    capabilities: { bridge: false, recall: config.capabilities.recall, fsPrimitives: config.capabilities.fsPrimitives },
    model: config.model, memoryPool: config.retryMemory === true ? 'per-challenge' : null,
    timeFacts: config.timeFacts === true, retryMemory: config.retryMemory === true,
    kb: kbManifestInfo(config.knowledge),
    redactedFields: ['platformToken', 'modelApiKey'],
  };
}

export async function runTsecBenchmark(config: TsecRunConfig, deps: SchedulerDeps): Promise<TsecRunSummary> {
  validateRunConfig(config);
  await mkdir(config.runRootDir, { recursive: true, mode: 0o700 });
  await writeFile(path.join(config.runRootDir, 'run-config.json'), JSON.stringify(sanitizeConfigForDisk(config), null, 2) + '\n', { mode: 0o600 });
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const startedMs = now();
  const windowMs = config.windowMinutes * 60_000;
  const reserveMs = config.closeReserveMinutes * 60_000;
  const prepareReserveMs = (config.prepareReserveMinutes ?? TSEC_POLICY_DEFAULTS.prepareReserveMinutes) * 60_000;
  const eventsFile = path.join(config.runRootDir, 'scheduler-events.jsonl');
  const logEvent = async (type: string, detail: Record<string, unknown>) => {
    await appendFile(eventsFile, JSON.stringify({ at: new Date(now()).toISOString(), type, ...detail }) + '\n');
  };

  let authErrorCount = 0;
  let authFail = false;
  const globalAbort = new AbortController();
  const onPlatformStatus = (httpStatus?: number) => {
    if (httpStatus === 401 || httpStatus === 403) {
      authErrorCount += 1;
      if (authErrorCount >= AUTH_FAIL_CLOSED_THRESHOLD) { authFail = true; globalAbort.abort(); }
    }
  };

  // 拉题单（失败有限重试 3 次；401/403 立即 fail-closed）。
  let challenges: ChallengeInfo[] = [];
  try {
    for (let t = 0; t < 3; t += 1) {
      try { challenges = await deps.listClient.listChallenges(); break; } catch (err) {
        const st = (err as { httpStatus?: unknown } | null)?.httpStatus;
        if (st === 401 || st === 403) { authFail = true; break; }
        if (t === 2) throw err;
        await sleep(1500 * (t + 1));
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // 非 401/403 的题单失败（网络/5xx/超时）是平台不可达，不是凭据失效；如实分类避免运维误判。
    const summary = buildSummary(config, startedMs, now(), 'platform_unreachable', [], [], {}, 'listChallenges_failed: ' + msg);
    await writeFile(path.join(config.runRootDir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n', { mode: 0o600 });
    return summary;
  }
  if (authFail) {
    const summary = buildSummary(config, startedMs, now(), 'auth_fail_closed', [], [], {}, 'listChallenges auth failed');
    await writeFile(path.join(config.runRootDir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n', { mode: 0o600 });
    return summary;
  }

  const { pool, skippedCompleted } = selectInitialPool(challenges, config.only, config.exclude);
  const tracks = new Map<string, LedgerTrack>();
  for (const ch of pool) {
    tracks.set(ch.uniqueCode, {
      attemptsUsed: 0, initialCorrectAtList: ch.correctFlagCount, initialCorrectAtFirstStart: ch.correctFlagCount,
      finalCorrect: ch.correctFlagCount, totalFlagCount: ch.flagCount || 1, solvedByThisRun: false,
    });
  }
  const mult = config.multiFlagBudgetMultiplier ?? TSEC_POLICY_DEFAULTS.multiFlagBudgetMultiplier;
  const withBudget = (item: ChallengeInfo, attemptNo: number) => ({
    poolItem: item, attemptNo,
    budgetMin: taskBudgetMinutes(config.perTaskMinutes, item.flagCount || 1, mult),
  });
  let queue: Array<{ poolItem: ChallengeInfo; attemptNo: number; budgetMin: number }> = pool.map((item) => withBudget(item, 1));
  let wave = 1;
  const active = new Map<number, Promise<void>>();
  const attempts: AttemptOutcome[] = [];
  const windowSkippedRetryCodes = new Set<string>();
  let stoppedReason: TsecRunSummary['stoppedReason'] = 'queue_exhausted';

  const runOne = async (slotIndex: number, poolItem: ChallengeInfo, attemptNo: number): Promise<void> => {
    const track = tracks.get(poolItem.uniqueCode)!;
    track.attemptsUsed = attemptNo;
    await logEvent('attempt_start', { uniqueCode: poolItem.uniqueCode, attempt: attemptNo, slotIndex, wave });
    let outcome: AttemptOutcome;
    try {
      outcome = await runSingleAttempt({
        config, deps, poolItem, attemptNo, slotIndex, onPlatformStatus, signal: globalAbort.signal,
      });
    } catch (err) {
      // 兜底收割：任何未预期异常都不允许泄漏平台环境。
      let closeOk = false;
      try { await deps.createPlatformClient(poolItem.uniqueCode).close(poolItem.uniqueCode); closeOk = true; } catch { closeOk = false; }
      outcome = {
        uniqueCode: poolItem.uniqueCode, attempt: attemptNo, slotIndex, status: 'error', terminationReason: 'agent_error', goalReached: false,
        totalFlagCount: track.totalFlagCount, initialCorrect: track.initialCorrectAtFirstStart, finalCorrect: track.finalCorrect,
        gainedCorrect: 0, durationMs: 0, closeOk, leakedEnv: !closeOk,
        metricsValid: null, modelRequestsAfterGoalDone: null, promptPurityClean: null,
        error: (err instanceof Error ? err.message : String(err)).slice(0, 200), runDir: config.runRootDir,
      };
    }
    if (!outcome.closeOk) {
      try { await deps.createPlatformClient(poolItem.uniqueCode).close(poolItem.uniqueCode); } catch { /* 已尽力 */ }
    }
    attempts.push(outcome);
    if (attemptNo === 1) track.initialCorrectAtFirstStart = outcome.initialCorrect;
    track.finalCorrect = Math.max(track.finalCorrect, outcome.finalCorrect);
    track.totalFlagCount = outcome.totalFlagCount;
    if (outcome.goalReached) track.solvedByThisRun = true;
    await logEvent('attempt_end', {
      uniqueCode: outcome.uniqueCode, attempt: outcome.attempt, slotIndex, status: outcome.status,
      initialCorrect: outcome.initialCorrect, finalCorrect: outcome.finalCorrect, closeOk: outcome.closeOk,
    });
  };

  try {
    while (true) {
      if (authFail) { stoppedReason = 'auth_fail_closed'; globalAbort.abort(); break; }
      const elapsed = now() - startedMs;
      if (elapsed >= windowMs) { stoppedReason = 'window_reached'; globalAbort.abort(); break; }

      for (let slot = 0; slot < config.slots; slot += 1) {
        if (active.has(slot) || queue.length === 0) continue;
        const idx = pickNextDispatchableIndex(queue.map((t) => t.budgetMin), now(), startedMs, windowMs, reserveMs, prepareReserveMs);
        if (idx < 0) break;
        const task = queue.splice(idx, 1)[0];
        const p = runOne(slot, task.poolItem, task.attemptNo).finally(() => { active.delete(slot); });
        active.set(slot, p);
      }

      if (active.size === 0) {
        if (queue.length > 0) {
          // 队列还有题但已进入收尾预留期：不再开新题。
          queue = [];
          stoppedReason = 'window_reached';
          break;
        }
        // 一波全部跑完：波次生成与实际派发使用完全相同的容纳谓词（每题 budgetMin + prepareReserve + closeReserve），杜绝假波次。
        if (wave < config.maxAttempts) {
          const retryItems = pool.filter((ch) => {
            const tr = tracks.get(ch.uniqueCode)!;
            return !tr.solvedByThisRun && tr.finalCorrect < tr.totalFlagCount && tr.attemptsUsed < config.maxAttempts;
          });
          const retryQueue = retryItems.map((poolItem) => withBudget(poolItem, tracks.get(poolItem.uniqueCode)!.attemptsUsed + 1));
          const fitNow = retryQueue.filter((t) => canFitBudgetInWindow(t.budgetMin, now(), startedMs, windowMs, reserveMs, prepareReserveMs));
          const fitSet = new Set(fitNow.map((t) => t.poolItem.uniqueCode));
          for (const t of retryQueue) if (!fitSet.has(t.poolItem.uniqueCode)) windowSkippedRetryCodes.add(t.poolItem.uniqueCode);
          if (fitNow.length > 0) {
            wave += 1;
            queue = fitNow;
            await logEvent('wave_enqueue', { wave, count: queue.length });
            continue;
          }
          if (retryItems.length > 0) { stoppedReason = 'window_reached'; break; }
        }
        stoppedReason = shouldStopDispatch(now(), startedMs, windowMs, reserveMs) ? 'window_reached' : 'queue_exhausted';
        break;
      }
      await sleep(50);
    }
  } finally {
    await Promise.allSettled([...active.values()]);
  }

  const challengesOut: TsecRunSummary['challenges'] = {};
  for (const [code, tr] of tracks) {
    challengesOut[code] = {
      initialCorrectAtFirstStart: tr.initialCorrectAtFirstStart, initialCorrectAtList: tr.initialCorrectAtList, finalCorrect: tr.finalCorrect,
      totalFlagCount: tr.totalFlagCount, attemptsUsed: tr.attemptsUsed, solvedByThisRun: tr.solvedByThisRun,
    };
  }
  const summary = buildSummary(config, startedMs, now(), stoppedReason, pool, skippedCompleted, challengesOut, undefined, attempts);
  summary.notAttemptedWindowSkipped = Object.entries(challengesOut).filter(([, v]) => v.attemptsUsed === 0).map(([code]) => code);
  summary.windowSkippedRetryCodes = [...windowSkippedRetryCodes].sort();
  await writeFile(path.join(config.runRootDir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n', { mode: 0o600 });
  return summary;
}

function buildSummary(
  config: TsecRunConfig, startedMs: number, endMs: number, stoppedReason: TsecRunSummary['stoppedReason'],
  pool: ChallengeInfo[], skippedCompleted: ChallengeInfo[],
  challenges: TsecRunSummary['challenges'], fatalError?: string, attempts: AttemptOutcome[] = [],
): TsecRunSummary & { fatalError?: string } {
  const finalMap = Object.values(challenges);
  const sum: TsecRunSummary & { fatalError?: string } = {
    runId: config.runId, runMode: config.runMode,
    startedAt: new Date(startedMs).toISOString(), finishedAt: new Date(endMs).toISOString(),
    durationMs: Math.max(0, endMs - startedMs), stoppedReason,
    config: sanitizeConfigForDisk(config),
    totals: {
      poolSize: pool.length,
      skippedCompletedCount: skippedCompleted.length,
      finishedChallengeCount: finalMap.length,
      fullySolvedThisRunCount: finalMap.filter((c) => c.solvedByThisRun).length,
      fullySolvedAtEndByPlatformCount: finalMap.filter((c) => c.finalCorrect >= c.totalFlagCount).length,
      gainedFlagsTotal: finalMap.reduce((acc, c) => acc + Math.max(0, c.finalCorrect - c.initialCorrectAtFirstStart), 0),
      leakedEnvCount: attempts.filter((a) => a.leakedEnv).length,
      attemptsTotal: attempts.length,
      promptPurityViolations: attempts.filter((a) => a.promptPurityClean === false).length,
    },
    skippedCompleted: skippedCompleted.map((c) => c.uniqueCode),
    challenges,
    attempts,
  };
  if (fatalError) sum.fatalError = fatalError.slice(0, 300);
  return sum;
}

