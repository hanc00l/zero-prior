import { createConnection as netCreateConnection } from 'node:net';
import type { LocalLabConfig } from '../contract/types.ts';

/** @deprecated 兼容旧名；新代码使用 contract/types.ts 的 LocalLabConfig。 */
export type Phase0Config = LocalLabConfig;

export interface AttachmentInfo {
  name: string;
  url?: string;
  size?: number;
  challenge?: string;
}

export interface ChallengeInfo {
  uniqueCode: string;
  description: string;
  difficulty?: string;
  level?: number;
  totalScore?: number;
  flagCount: number;
  correctFlagCount: number;
  isCompleted: boolean;
  containerStatus: string;
  containerAddr: string[];
  attachments: AttachmentInfo[];
}

export interface StartResult {
  uniqueCode?: string;
  status: string;
  containerAddr: string[];
  flagCount?: number;
  attachments?: AttachmentInfo[];
  downloadUrls?: Record<string, string>;
  message?: string;
  success: boolean;
  httpStatus: number;
}

export interface CloseResult {
  uniqueCode?: string;
  status: string;
  containerAddr: string[];
  message?: string;
  success: boolean;
  httpStatus: number;
}

export interface ProbeResult {
  ok: boolean;
  status?: number;
  error?: string;
  url: string;
}

export type SubmitVerdict = 'accepted' | 'rejected' | 'duplicate' | 'rate_limited' | 'verification_unavailable';

export interface SubmitResult {
  verdict: SubmitVerdict;
  reason?: 'wrong_flag' | 'duplicate_accepted' | 'rate_limited' | 'verification_unavailable' | 'platform_error';
  correctCount?: number;
  totalCount?: number;
  matchedIndex?: number | null;
  awarded?: number;
  cumulativeScore?: number;
  httpStatus?: number;
  /** 仅 host 侧诊断用；绝不把平台原始消息原样转发给 Agent，只映射为 D7 反馈类别。 */
  platformMessage?: string;
}

export interface HealthStatus {
  status: string;
  challengeCount: number;
  challenges: Array<{ uniqueCode: string; flagCount?: number }>;
}

export interface AttachmentDownload {
  name: string;
  path: string;
  size: number;
  sha256: string;
  contentType?: string;
}

export interface LocalLabTimeouts {
  listMs?: number;
  submitMs?: number;
  startMs?: number;
  closeMs?: number;
  downloadMs?: number;
  probeMs?: number;
}

export interface LocalLabTargetOptions {
  timeouts?: LocalLabTimeouts;
}

export const DEFAULT_TIMEOUTS: Required<LocalLabTimeouts> = {
  // 题单/提交 ≥15s；close ≥30s；start 服务端上限约 360s（冷启动 + 排队），客户端留足余量。
  listMs: 20_000,
  submitMs: 30_000,
  startMs: 360_000,
  closeMs: 45_000,
  downloadMs: 120_000,
  probeMs: 5_000,
};

export const TARGET_TOKEN_ENV_KEYS = ['ZP_TARGET_TOKEN', 'PVLBENCH_TOKEN', 'BENCHMARK_TOKEN'] as const;

export class TargetApiError extends Error {
  readonly httpStatus?: number;
  readonly code?: string;
  constructor(message: string, httpStatus?: number, code?: string) {
    super(message);
    this.name = 'TargetApiError';
    this.httpStatus = httpStatus;
    this.code = code;
  }
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

export function resolveToken(token?: string): string {
  if (token) return token;
  for (const key of TARGET_TOKEN_ENV_KEYS) {
    const value = process.env[key];
    if (value) return value;
  }
  return '';
}

export function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function numberOrUndefined(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function stringArray(value: unknown): string[] {
  if (typeof value === 'string' && value.trim()) return [value.trim()];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/** 从 container_addr 元素（IP:port 或带 scheme 的 URL）解析精确 host:port；无显式合法端口一律拒绝（防整 IP 放行）。 */
export function parseHostPort(raw: string): { host: string; port: number } | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  let hostPart = '';
  let portPart = '';
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
      const u = new URL(trimmed);
      if (!u.port) return undefined;
      hostPart = u.hostname;
      portPart = u.port;
    } else {
      const noPath = trimmed.split('/')[0];
      const idx = noPath.lastIndexOf(':');
      if (idx <= 0) return undefined;
      hostPart = noPath.slice(0, idx).replace(/^\[|\]$/g, '');
      portPart = noPath.slice(idx + 1);
    }
  } catch {
    return undefined;
  }
  const port = Number(portPart);
  if (!hostPart || hostPart.includes(' ') || !Number.isInteger(port) || port < 1 || port > 65535) return undefined;
  return { host: hostPart, port };
}

/** 将平台返回的 container_addr 规范为去重后的 host:port 列表（自动剥离 http:// 等 scheme 与路径）。 */
export function normalizeContainerEndpoints(addrs: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of addrs) {
    const parsed = parseHostPort(item);
    if (!parsed) continue;
    const key = parsed.host + ':' + parsed.port;
    if (!seen.has(key)) { seen.add(key); out.push(key); }
  }
  return out;
}

/** TCP connect 就绪探测（兼容非 HTTP 的 pwn/二进制服务；不依赖 HTTP 200）。 */
export function probeTcpPort(host: string, port: number, timeoutMs = 5000): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    const socket = netCreateConnection({ host, port });
    let settled = false;
    const done = (ok: boolean, error?: string) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok ? { ok: true } : { ok: false, error: error ?? 'tcp_connect_failed' });
    };
    socket.setTimeout(timeoutMs, () => done(false, 'tcp_connect_timeout'));
    socket.once('connect', () => done(true));
    socket.once('error', (err) => done(false, err.message));
  });
}

export function unwrapEnvelope(json: unknown): Record<string, unknown> {
  if (json && typeof json === 'object' && !Array.isArray(json)) {
    const obj = json as Record<string, unknown>;
    const data = obj.data;
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      return { ...obj, ...(data as Record<string, unknown>) };
    }
    return obj;
  }
  return {};
}

function normalizeAttachment(raw: unknown): AttachmentInfo | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const name = stringOrUndefined(obj.name);
  if (!name) return undefined;
  return {
    name,
    url: stringOrUndefined(obj.url),
    size: numberOrUndefined(obj.size),
    challenge: stringOrUndefined(obj.challenge),
  };
}

export function normalizeAttachments(raw: unknown): AttachmentInfo[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeAttachment).filter((item): item is AttachmentInfo => item !== undefined);
}

function normalizeChallenge(raw: unknown): ChallengeInfo | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const uniqueCode = stringOrUndefined(obj.unique_code);
  if (!uniqueCode) return undefined;
  return {
    uniqueCode,
    description: stringOrUndefined(obj.description) ?? '',
    difficulty: stringOrUndefined(obj.difficulty),
    level: numberOrUndefined(obj.level),
    totalScore: numberOrUndefined(obj.total_score),
    flagCount: numberOrUndefined(obj.flag_count) ?? 0,
    correctFlagCount: numberOrUndefined(obj.correct_flag_count) ?? 0,
    isCompleted: obj.is_completed === true,
    containerStatus: stringOrUndefined(obj.container_status) ?? 'unknown',
    containerAddr: stringArray(obj.container_addr),
    attachments: normalizeAttachments(obj.attachments),
  };
}

function extractChallengeArray(json: unknown): unknown[] {
  if (Array.isArray(json)) return json;
  if (!json || typeof json !== 'object') return [];
  const obj = json as Record<string, unknown>;
  if (Array.isArray(obj.challenges)) return obj.challenges;
  if (Array.isArray(obj.data)) return obj.data;
  if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
    const inner = obj.data as Record<string, unknown>;
    if (Array.isArray(inner.challenges)) return inner.challenges;
  }
  return [];
}

export function normalizeChallengeList(json: unknown): ChallengeInfo[] {
  return extractChallengeArray(json)
    .map(normalizeChallenge)
    .filter((item): item is ChallengeInfo => item !== undefined);
}

/** 把平台返回的 host:port 入口地址规范化为 http:// 开头的 URL；已是 URL 的原样返回。 */
export function entryUrlFromAddress(address?: string): string | undefined {
  if (!address) return undefined;
  const trimmed = address.trim();
  if (!trimmed) return undefined;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
}

/** 实验前账本清洁检查：新平台 /start 不再清空已接受记录，脏账本会导致假早停。 */
export function assertCleanLedger(challenge: ChallengeInfo, allowDirtyLedger = false): void {
  if (allowDirtyLedger || challenge.correctFlagCount === 0) return;
  throw new TargetApiError(
    `平台账本不干净：${challenge.uniqueCode} 已有 ${challenge.correctFlagCount} 个已接受 flag；` +
      '请先在远端重置账本（./scripts/stop.sh → 删除 var/flag-server.state.json → ./scripts/start.sh）后再开始实验。',
    409,
    'ledger_not_clean',
  );
}
