// tsec 调度策略常量与纯函数（用户 2026-12-31 指定基线；2027-01-01 用户调整为：3 槽位 / 30m / 多 flag ×1.5 / 重试 1 次（maxAttempts=2） / 总窗口 90m）。
// 优先级：CLI 显式参数 > 环境变量（测试传入）> 本文件代码常量默认值（修改策略只需改 TSEC_POLICY_DEFAULTS 或用 env 覆盖）。

export const TSEC_POLICY_DEFAULTS = {
  slots: 3,
  perTaskMinutes: 30,
  multiFlagBudgetMultiplier: 1.5,
  maxAttempts: 2,
  windowMinutes: 90,
  closeReserveMinutes: 2,
  /** 开题准备预留（start/TCP 探活/附件下载等开销），计入窗口容纳判断，避免 Brief 预算虚标。 */
  prepareReserveMinutes: 5,
  readyTimeoutSec: 90,
} as const;

export interface PolicyValues {
  slots: number;
  perTaskMinutes: number;
  multiFlagBudgetMultiplier: number;
  maxAttempts: number;
  windowMinutes: number;
  closeReserveMinutes: number;
  prepareReserveMinutes: number;
  readyTimeoutSec: number;
  only: string[];
  exclude: string[];
}

function splitCodeList(raw: string | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,\n]+/)) {
    const c = part.trim();
    if (c && !seen.has(c)) { seen.add(c); out.push(c); }
  }
  return out;
}

function positiveNum(raw: string | undefined, fallback: number, allowZero: boolean, label: string): number {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || (allowZero ? n < 0 : n <= 0)) throw new Error(`invalid env numeric ${label}: ${raw}`);
  return n;
}

export function resolvePolicyFromEnv(
  env: Record<string, string | undefined>,
  overrides: Partial<PolicyValues> = {},
): PolicyValues {
  const base: PolicyValues = {
    slots: positiveNum(env.BENCHMARK_SLOTS, TSEC_POLICY_DEFAULTS.slots, false, 'BENCHMARK_SLOTS'),
    perTaskMinutes: positiveNum(env.BENCHMARK_PER_TASK_MINUTES, TSEC_POLICY_DEFAULTS.perTaskMinutes, false, 'BENCHMARK_PER_TASK_MINUTES'),
    multiFlagBudgetMultiplier: positiveNum(env.BENCHMARK_MULTI_FLAG_MULTIPLIER, TSEC_POLICY_DEFAULTS.multiFlagBudgetMultiplier, false, 'BENCHMARK_MULTI_FLAG_MULTIPLIER'),
    maxAttempts: positiveNum(env.BENCHMARK_MAX_ATTEMPTS, TSEC_POLICY_DEFAULTS.maxAttempts, false, 'BENCHMARK_MAX_ATTEMPTS'),
    windowMinutes: positiveNum(env.BENCHMARK_WINDOW_MINUTES, TSEC_POLICY_DEFAULTS.windowMinutes, false, 'BENCHMARK_WINDOW_MINUTES'),
    closeReserveMinutes: positiveNum(env.BENCHMARK_CLOSE_RESERVE_MINUTES, TSEC_POLICY_DEFAULTS.closeReserveMinutes, true, 'BENCHMARK_CLOSE_RESERVE_MINUTES'),
    prepareReserveMinutes: positiveNum(env.BENCHMARK_PREPARE_RESERVE_MINUTES, TSEC_POLICY_DEFAULTS.prepareReserveMinutes, true, 'BENCHMARK_PREPARE_RESERVE_MINUTES'),
    readyTimeoutSec: positiveNum(env.BENCHMARK_READY_TIMEOUT_SEC, TSEC_POLICY_DEFAULTS.readyTimeoutSec, false, 'BENCHMARK_READY_TIMEOUT_SEC'),
    only: splitCodeList(env.BENCHMARK_ONLY),
    exclude: splitCodeList(env.BENCHMARK_EXCLUDE),
  };
  const merged: PolicyValues = { ...base };
  for (const [k, v] of Object.entries(overrides) as Array<[keyof PolicyValues, PolicyValues[keyof PolicyValues] | undefined]>) {
    if (v !== undefined) (merged as unknown as Record<string, unknown>)[k] = v;
  }
  if (!(merged.closeReserveMinutes >= 0) || !(merged.prepareReserveMinutes >= 0)) {
    throw new Error('closeReserveMinutes and prepareReserveMinutes must be >= 0');
  }
  if (!(merged.closeReserveMinutes + merged.prepareReserveMinutes < merged.windowMinutes)) {
    throw new Error(`closeReserveMinutes + prepareReserveMinutes (${merged.closeReserveMinutes + merged.prepareReserveMinutes}) must be < windowMinutes (${merged.windowMinutes})`);
  }
  return merged;
}

/** 单题预算分钟：多 flag 题（totalFlagCount > 1）按 multiplier 放大；客观 flag 数量事实，不使用 difficulty。 */
export function taskBudgetMinutes(perTaskMinutes: number, totalFlagCount: number, multiplier: number): number {
  if (totalFlagCount > 1) return Number((perTaskMinutes * multiplier).toFixed(4));
  return perTaskMinutes;
}

/**
 * 窗口内任务派发选择纯函数：从队列中找第一个“本题完整预算 + 开题准备预留 + 收尾预留”都能放进剩余窗口的任务索引。
 * 开题准备预留覆盖 start 拉起/TCP 探活/附件下载等准备开销，避免尾部题目 Brief 预算被窗口硬截止提前截断；
 * prepareReserveMs 默认 0（纯函数向后兼容），由调度器按 policy 常量/env/CLI 传入。
 */
export function pickNextDispatchableIndex(
  budgetMinutesList: readonly number[],
  nowMs: number,
  startedAtMs: number,
  windowMs: number,
  closeReserveMs: number,
  prepareReserveMs = 0,
): number {
  if (nowMs >= startedAtMs + windowMs) return -1;
  const budgetDeadline = startedAtMs + windowMs - closeReserveMs;
  for (let i = 0; i < budgetMinutesList.length; i += 1) {
    const bMs = budgetMinutesList[i] * 60_000;
    if (nowMs + prepareReserveMs + bMs <= budgetDeadline) return i;
  }
  return -1;
}

/** 与 pickNextDispatchableIndex 完全同一规则的纯函数判断：本题预算当前时刻能否完整容纳进剩余窗口（含准备预留与收尾预留）。 */
export function canFitBudgetInWindow(
  budgetMinutes: number,
  nowMs: number,
  startedAtMs: number,
  windowMs: number,
  closeReserveMs: number,
  prepareReserveMs = 0,
): boolean {
  return pickNextDispatchableIndex([budgetMinutes], nowMs, startedAtMs, windowMs, closeReserveMs, prepareReserveMs) === 0;
}

