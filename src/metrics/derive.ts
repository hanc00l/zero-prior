import { createHash } from 'node:crypto';
import { zstdDecompressSync } from 'node:zlib';
import { readdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';

export interface DeriveMetricsInput {
  dshHomeDir: string;
  /** 本轮 runner 开始时间（epoch ms）；早于该时间开始的残留会话不计入指标。 */
  runStartedAt?: number;
  redactSecrets?: string[];
}

interface SessionEvent {
  type?: string;
  time?: number;
  data?: Record<string, unknown>;
  [key: string]: unknown;
}

async function findSessionFiles(root: string): Promise<string[]> {
  const out: string[] = [];
  async function visit(dir: string): Promise<void> {
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch {
      // 目录不存在/不可读时视为无会话；metricsValid 会因 sessionFileCount=0 判 false。
      return;
    }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) await visit(p);
      else if (e.isFile() && e.name.startsWith('session') && (e.name.endsWith('.jsonl.zstd') || e.name.endsWith('.jsonl'))) out.push(p);
    }
  }
  await visit(root);
  return out.sort();
}

interface ParsedSession {
  events: SessionEvent[];
  malformedLines: number;
}

function readSessionFile(file: string): ParsedSession {
  // 使用 Node 内置 zstdDecompressSync（与 runtime-plugin recall 同源）：不依赖外部 zstd 二进制，hosted 容器内也可直接解压。
  const raw = file.endsWith('.zstd')
    ? zstdDecompressSync(readFileSync(file)).toString('utf8')
    : readFileSync(file, 'utf8');
  const events: SessionEvent[] = [];
  let malformedLines = 0;
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try { events.push(JSON.parse(line) as SessionEvent); } catch {
      // 残行/损坏行计入 parseErrors，由 metricsValid 判无效，避免静默漏计。
      malformedLines += 1;
    }
  }
  return { events, malformedLines };
}

/** 取会话事件中最早的时间戳；无时间戳事件返回 undefined。 */
function earliestEventTime(events: SessionEvent[]): number | undefined {
  let earliest: number | undefined;
  for (const e of events) {
    if (typeof e.time !== 'number' || !Number.isFinite(e.time)) continue;
    if (earliest === undefined || e.time < earliest) earliest = e.time;
  }
  return earliest;
}

function textOfContent(content: unknown): string {
  if (!Array.isArray(content)) return '';
  return content.map((b) => {
    if (b && typeof b === 'object' && typeof (b as { text?: unknown }).text === 'string') return (b as { text: string }).text;
    return '';
  }).join('\n');
}

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export async function deriveRunMetrics(input: DeriveMetricsInput): Promise<Record<string, unknown>> {
  const files = await findSessionFiles(path.join(input.dshHomeDir, 'sessions'));
  const sessions: Array<{ file: string; events: SessionEvent[]; isRoot: boolean }> = [];
  const parseErrors: string[] = [];
  let ignoredStaleSessionCount = 0;
  for (const f of files) {
    try {
      const { events, malformedLines } = readSessionFile(f);
      if (malformedLines > 0) {
        parseErrors.push(path.basename(path.dirname(f)) + ': ' + malformedLines + ' malformed line(s)');
      }
      if (input.runStartedAt !== undefined) {
        const earliest = earliestEventTime(events);
        if (earliest !== undefined && earliest < input.runStartedAt) {
          // 早于本轮开始的会话属于历史/残留运行，不参与本轮指标。
          ignoredStaleSessionCount += 1;
          continue;
        }
      }
      const isRoot = events.some((e) => e.type === 'user/message' && JSON.stringify(e.data ?? {}).includes('goal:'));
      sessions.push({ file: f, events, isRoot });
    } catch (err) {
      parseErrors.push(path.basename(path.dirname(f)) + ': ' + (err instanceof Error ? err.message : String(err)).slice(0, 200));
    }
  }
  const rootSessions = sessions.filter((s) => s.isRoot);
  const childSessions = sessions.filter((s) => !s.isRoot);
  // 选取根会话用于 priorAudit（多个根会话时取事件最多者）；成本与工具统计聚合全部会话。
  const root = (rootSessions.sort((a, b) => b.events.length - a.events.length)[0] ?? sessions.sort((a, b) => b.events.length - a.events.length)[0])?.events ?? [];

  const redact = (s: string): string => {
    let out = s;
    for (const secret of input.redactSecrets ?? []) {
      if (secret && secret.length >= 8) out = out.split(secret).join('<redacted>');
    }
    return out;
  };

  let steps = 0;
  let inputTokens = 0, cacheReadTokens = 0, outputTokens = 0;
  const toolCounts: Record<string, number> = {};
  const calls = new Map<string, { name: string; time: number; value?: string }>();
  const results = new Map<string, { time: number; text: string }>();

  for (const s of sessions) {
    for (const e of s.events) {
      if (e.type === 'assistant/message') {
        steps += 1;
        const usage = (e.data?.usage as Record<string, number> | undefined);
        if (usage) {
          inputTokens += usage.inputTokens ?? 0;
          cacheReadTokens += usage.cacheReadTokens ?? 0;
          outputTokens += usage.outputTokens ?? 0;
        }
      } else if (e.type === 'tool/call') {
        const name = String(e.data?.name ?? e.data?.tool ?? 'unknown');
        toolCounts[name] = (toolCounts[name] ?? 0) + 1;
        const rawCallId = String(e.data?.callId ?? '');
        const key = s.file + '#' + rawCallId;
        let flagValue: string | undefined;
        if (name === 'submit') {
          try {
            const args = JSON.parse(String(e.data?.arguments ?? '{}')) as { value?: unknown };
            if (typeof args.value === 'string') flagValue = args.value;
          } catch { /* 提交参数解析失败不影响指标派生 */ }
        }
        if (rawCallId) calls.set(key, { name, time: e.time ?? 0, value: flagValue });
      } else if (e.type === 'tool/result') {
        const rawCallId = String((e.data?.message as { toolCallId?: string } | undefined)?.toolCallId ?? '');
        const key = s.file + '#' + rawCallId;
        const text = textOfContent((e.data?.message as { content?: unknown } | undefined)?.content) || JSON.stringify(e.data ?? {});
        if (rawCallId) results.set(key, { time: e.time ?? 0, text });
      }
    }
  }

  const danglingToolCalls: string[] = [];
  for (const [key, call] of calls) {
    if (!results.has(key)) danglingToolCalls.push(call.name + ':' + key.slice(-16));
  }

  const promptTotal = inputTokens + cacheReadTokens;
  const flags: Array<Record<string, unknown>> = [];
  const goalMsg = root.find((e) => e.type === 'user/message' && JSON.stringify(e.data ?? {}).includes('goal:'));
  const t0 = goalMsg?.time ?? root[0]?.time ?? 0;
  let doneResultTime: number | undefined;

  const sortedResultEntries = [...results.entries()].sort((a, b) => a[1].time - b[1].time);
  const submitCalls = [...calls.entries()]
    .filter(([, call]) => call.name === 'submit')
    .map(([id, call]) => ({ id, time: call.time }))
    .sort((a, b) => a.time - b.time);
  const submissionCounts = { total: submitCalls.length, accepted: 0, rejected: 0, duplicate: 0, alreadyRejected: 0, rateLimited: 0, verificationUnavailable: 0, other: 0 };
  let firstAcceptedSubmitTime: number | undefined;
  for (const [id, res] of sortedResultEntries) {
    const call = calls.get(id);
    if (!call || call.name !== 'submit') continue;
    let parsed: { verdict?: string; done?: boolean; progress?: { goalAccepted?: number } } | undefined;
    try { parsed = JSON.parse(res.text); } catch { /* 回执不是合法 JSON 时跳过 */ }
    if (!parsed || !parsed.verdict) continue;
    switch (parsed.verdict) {
      case 'accepted': submissionCounts.accepted += 1; if (firstAcceptedSubmitTime === undefined) firstAcceptedSubmitTime = res.time; break;
      case 'rejected': submissionCounts.rejected += 1; break;
      case 'duplicate': submissionCounts.duplicate += 1; break;
      case 'already_rejected': submissionCounts.alreadyRejected += 1; break;
      case 'rate_limited': submissionCounts.rateLimited += 1; break;
      case 'verification_unavailable': submissionCounts.verificationUnavailable += 1; break;
      default: submissionCounts.other += 1; break;
    }
    if (parsed.done === true && doneResultTime === undefined) doneResultTime = res.time;
    if (parsed.verdict !== 'accepted' || !call.value) continue;
    const fp = sha256Hex(call.value).slice(0, 12);
    if (flags.some((f) => f.fingerprint12 === fp)) continue;
    let firstSeenTime: number | undefined;
    for (const [oid, other] of sortedResultEntries) {
      if (other.time > call.time) break;
      const oc = calls.get(oid);
      if (oc?.name === 'submit') continue;
      if (other.text.includes(call.value)) { firstSeenTime = other.time; break; }
    }
    const seenAt = firstSeenTime;
    const firstSubmitAfterSeen = seenAt !== undefined ? submitCalls.find((item) => item.time >= seenAt)?.time : undefined;
    flags.push({
      fingerprint12: fp,
      acceptedOffsetMs: t0 ? res.time - t0 : null,
      firstSeenOffsetMs: seenAt !== undefined && t0 ? seenAt - t0 : null,
      firstSeenToFirstSubmitMs: seenAt !== undefined && firstSubmitAfterSeen !== undefined ? firstSubmitAfterSeen - seenAt : null,
      firstSeenToAcceptedMs: seenAt !== undefined ? res.time - seenAt : null,
      goalAcceptedAfter: parsed.progress?.goalAccepted ?? null,
    });
  }
  const firstSubmitTime = submitCalls[0]?.time;
  const firstSubmitOffsetMs = firstSubmitTime !== undefined && t0 ? firstSubmitTime - t0 : null;
  const firstAcceptedSubmitOffsetMs = firstAcceptedSubmitTime !== undefined && t0 ? firstAcceptedSubmitTime - t0 : null;
  const modelStepsBeforeFirstSubmit = firstSubmitTime !== undefined
    ? sessions.reduce((acc, s) => acc + s.events.filter((e) => e.type === 'assistant/message' && (e.time ?? 0) <= firstSubmitTime).length, 0)
    : null;
  const toolCallsBeforeFirstSubmit = firstSubmitTime !== undefined
    ? [...calls.values()].filter((call) => call.name !== 'submit' && call.time < firstSubmitTime).length
    : null;

  // 统计达标后的模型请求：聚合 doneResultTime 之后所有会话的 assistant/message 次数。
  const modelRequestsAfterGoalDone = doneResultTime !== undefined
    ? sessions.reduce((acc, s) => acc + s.events.filter((e) => e.type === 'assistant/message' && (e.time ?? 0) > doneResultTime).length, 0)
    : null;

  const rootLastTime = root.reduce((m, e) => Math.max(m, e.time ?? 0), t0);
  const sysMsg = root.find((e) => e.type === 'system/message');
  const sysInner = sysMsg?.data?.message as { content?: unknown; source?: { sections?: Array<{ name?: string }> } } | undefined;
  const sysSections = sysInner?.source?.sections;
  const header = root.find((e) => e.type === 'request/header');
  const hdrInner = (header?.data?.header as { tools?: Array<{ name?: string }>; config?: unknown } | undefined);
  const reminders: string[] = [];
  for (const e of root) {
    if (e.type === 'user/message') {
      const txt = textOfContent(e.data?.content);
      if (txt.includes('<system-reminder>')) reminders.push(redact(txt));
    }
  }
  const briefText = textOfContent(goalMsg?.data?.content);

  const metricsValid = sessions.length > 0 && rootSessions.length > 0 && calls.size > 0 && parseErrors.length === 0;
  return {
    metricsValid,
    parseErrors,
    ignoredStaleSessionCount,
    sessionFileCount: sessions.length,
    rootSessionCount: rootSessions.length,
    childSessionCount: childSessions.length,
    rootAgentSessionMs: t0 ? rootLastTime - t0 : null,
    modelSteps: steps,
    toolCallsTotal: Object.values(toolCounts).reduce((a, b) => a + b, 0),
    toolCounts,
    toolCallCount: calls.size,
    toolResultCount: results.size,
    danglingToolCalls,
    submissionCounts,
    firstSubmitOffsetMs,
    firstAcceptedSubmitOffsetMs,
    modelStepsBeforeFirstSubmit,
    toolCallsBeforeFirstSubmit,
    modelRequestsAfterGoalDone,
    tokenUsage: {
      inputTokens,
      cacheReadTokens,
      outputTokens,
      promptTotal,
      totalTokens: promptTotal + outputTokens,
      cacheHitRate: promptTotal > 0 ? Number((cacheReadTokens / promptTotal).toFixed(4)) : null,
    },
    flags,
    priorAudit: {
      systemPromptSections: sysSections?.map((s) => s.name) ?? [],
      systemPromptText: redact(textOfContent(sysInner?.content)),
      advertisedTools: hdrInner?.tools?.map((t) => t.name) ?? [],
      modelConfig: hdrInner?.config ?? null,
      runtimeReminders: reminders,
      goalBrief: redact(briefText),
    },
  };
}
