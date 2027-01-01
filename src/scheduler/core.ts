// tsec 最小系统外层调度纯函数内核：题池过滤、无难度排序、波次重试、窗口与增量归属。
// 纯函数、零 I/O；严禁读取 ChallengeInfo.difficulty / level 参与排序或预算分层。

import { createHash } from 'node:crypto';
import type { ChallengeInfo } from '../targets/local-lab-protocol.ts';
import type { SlotNetworkSpec } from '../world/firewall.ts';
import type { AttemptStatus, AttemptTerminationReason, TsecRunConfig, TsecRunSummary } from './types.ts';

/** 纯函数：按种子确定性分半（SHA-256 排序后交错分配），与输入顺序无关、不相交且两组数量差≤1；绝不读 difficulty。 */
export function assignDeterministicSplit(codes: readonly string[], seed: string): { groupA: string[]; groupB: string[] } {
  if (!seed || !seed.trim()) throw new Error('split seed must be non-empty');
  const unique = [...new Set(codes.map((s) => s.trim()).filter((s) => s.length > 0))].sort();
  const digestOf = (c: string) => createHash('sha256').update(seed + '\0' + c, 'utf8').digest('hex');
  const ordered = [...unique].sort((a, b) => {
    const ha = digestOf(a); const hb = digestOf(b);
    return ha < hb ? -1 : ha > hb ? 1 : (a < b ? -1 : a > b ? 1 : 0);
  });
  const groupA: string[] = []; const groupB: string[] = [];
  ordered.forEach((code, i) => { (i % 2 === 0 ? groupA : groupB).push(code); });
  return { groupA: groupA.sort(), groupB: groupB.sort() };
}

/** 纯函数：布尔开关优先级——CLI 关闭参数 > CLI 开启参数 > 环境变量（1/true/on/yes 或 0/false/off/no）> 默认 false。 */
export function resolveBoolFlag(argv: readonly string[], onFlag: string, offFlag: string, envRaw: string | undefined): boolean {
  if (argv.includes(offFlag)) return false;
  if (argv.includes(onFlag)) return true;
  if (envRaw === undefined || envRaw.trim() === '') return false;
  const v = envRaw.trim().toLowerCase();
  if (v === '1' || v === 'true' || v === 'on' || v === 'yes') return true;
  if (v === '0' || v === 'false' || v === 'off' || v === 'no') return false;
  throw new Error('invalid boolean flag env value: ' + envRaw);
}

export function parseCodeList(raw: string | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[\n,]+/)) {
    const code = part.trim();
    if (code && !seen.has(code)) { seen.add(code); out.push(code); }
  }
  return out;
}

/** 题集切片过滤：exclude（黑名单）优先于 only（白名单），保持输入顺序。 */
export function filterChallengeCodes(codes: readonly string[], only: readonly string[] = [], exclude: readonly string[] = []): string[] {
  const onlySet = new Set(only);
  const excludeSet = new Set(exclude);
  return codes.filter((code) => {
    if (excludeSet.has(code)) return false;
    if (onlySet.size > 0 && !onlySet.has(code)) return false;
    return true;
  });
}

/** 生成初始题池：exclude 优先 → only → 剔除平台已完成或账本已满（isCompleted 或 correctFlagCount>=flagCount）的题 → 按 unique_code 码点字典序（不读 difficulty）。 */
export function selectInitialPool(
  challenges: readonly ChallengeInfo[],
  only: readonly string[] = [],
  exclude: readonly string[] = [],
): { pool: ChallengeInfo[]; skippedCompleted: ChallengeInfo[] } {
  const byCode = new Map<string, ChallengeInfo>();
  for (const ch of challenges) if (!byCode.has(ch.uniqueCode)) byCode.set(ch.uniqueCode, ch);
  const orderedCodes = filterChallengeCodes([...byCode.keys()], only, exclude).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const pool: ChallengeInfo[] = [];
  const skippedCompleted: ChallengeInfo[] = [];
  for (const code of orderedCodes) {
    const ch = byCode.get(code)!;
    if (ch.isCompleted || (ch.flagCount > 0 && ch.correctFlagCount >= ch.flagCount)) skippedCompleted.push(ch);
    else pool.push(ch);
  }
  return { pool, skippedCompleted };
}

export function validateRunConfig(config: TsecRunConfig): void {
  if (!Number.isInteger(config.slots) || config.slots < 1 || config.slots > 50) throw new Error('invalid slots: ' + config.slots);
  if (!Number.isInteger(config.maxAttempts) || config.maxAttempts < 1 || config.maxAttempts > 20) throw new Error('invalid maxAttempts: ' + config.maxAttempts);
  if (!(config.perTaskMinutes > 0)) throw new Error('invalid perTaskMinutes: ' + config.perTaskMinutes);
  if (!(config.windowMinutes > 0)) throw new Error('invalid windowMinutes: ' + config.windowMinutes);
  if (config.closeReserveMinutes < 0 || config.closeReserveMinutes >= config.windowMinutes) throw new Error('invalid closeReserveMinutes: ' + config.closeReserveMinutes);
  const prepareReserve = config.prepareReserveMinutes ?? 0;
  if (!Number.isFinite(prepareReserve) || prepareReserve < 0) throw new Error('invalid prepareReserveMinutes: ' + String(config.prepareReserveMinutes));
  if (config.closeReserveMinutes + prepareReserve >= config.windowMinutes) {
    throw new Error('closeReserveMinutes + prepareReserveMinutes must be < windowMinutes');
  }
  if (!config.platformBaseUrl || !config.platformToken) throw new Error('platformBaseUrl and platformToken required in memory');
  if (config.runMode === 'hosted' && config.model.baseUrl) {
    // hosted 网关 URL 由 entry.ts 在启动 DSH 前 fail-closed 校验，这里先校验输入可解析。
    void new URL(config.model.baseUrl);
  }
}

/** 进程退出码映射：0=正常收尾；2=平台凭据 fail-closed；3=平台不可达/熔断。 */
export function schedulerExitCode(reason: TsecRunSummary['stoppedReason']): number {
  if (reason === 'auth_fail_closed') return 2;
  if (reason === 'platform_unreachable' || reason === 'platform_circuit_breaker') return 3;
  return 0;
}

/** 窗口熔断：到达 (deadline - 收尾预留) 后禁止派发新任务。 */
export function shouldStopDispatch(nowMs: number, startedAtMs: number, windowMs: number, closeReserveMs: number): boolean {
  return nowMs >= startedAtMs + windowMs - closeReserveMs;
}

/**
 * @deprecated 向后兼容保留；runner 自 A3 起改用按题真实 budgetMinutes 与 prepareReserve 判断（canFitBudgetInWindow），不再用固定 perTaskMs。
 * 判断未完成题是否还值得再排一波 fresh 重试。
 */
export function canScheduleAnotherAttempt(nowMs: number, startedAtMs: number, windowMs: number, closeReserveMs: number, perTaskMs: number): boolean {
  if (shouldStopDispatch(nowMs, startedAtMs, windowMs, closeReserveMs)) return false;
  return nowMs + perTaskMs <= startedAtMs + windowMs - closeReserveMs;
}

/** 纯函数：按状态与平台确认结果推导显式终止原因（C-3）。 */
export function resolveTerminationReason(input: { status: AttemptStatus; goalReached: boolean; error?: string }): AttemptTerminationReason {
  if (input.status === 'already_satisfied') return 'already_satisfied';
  if (input.goalReached) return 'goal_done';
  if (input.status === 'infra_failed') return 'infra_failed';
  if (input.status === 'timeout') return 'budget_timeout';
  if (input.status === 'error' || input.error) return 'agent_error';
  return 'agent_finished_unsolved';
}

/** 本轮真实增量得分 flag 数：平台账本非零时绝不把开跑前已有 flag 冒领为本轮贡献。 */
export function computeGainedCorrect(initialCorrect: number, finalCorrect: number): number {
  return Math.max(0, finalCorrect - initialCorrect);
}

/** 槽位网络分配：slot 0..230 -> 172.32.0.20..250（避开旧默认 172.32.0.10）。 */
export function assignSlotNetwork(slotIndex: number, submitPort: number): SlotNetworkSpec {
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex > 230) throw new Error('slotIndex out of range: ' + slotIndex);
  return { slotId: 's' + slotIndex, containerIp: '172.32.0.' + String(20 + slotIndex), submitPort };
}

/** 解析附件在平台返回中的下载地址（start.downloadUrls 优先，其次 attachments[].url）。 */
export function resolveAttachmentDownloadUrl(
  attachment: { name: string; url?: string },
  downloadUrls: Record<string, string> | undefined,
): string | undefined {
  if (downloadUrls && typeof downloadUrls[attachment.name] === 'string') return downloadUrls[attachment.name];
  return attachment.url;
}

