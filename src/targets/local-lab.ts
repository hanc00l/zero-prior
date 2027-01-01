import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_TIMEOUTS,
  TARGET_TOKEN_ENV_KEYS,
  TargetApiError,
  errorMessage,
  numberOrUndefined,
  normalizeAttachments,
  normalizeChallengeList,
  resolveToken,
  sleep,
  stringArray,
  stringOrUndefined,
  unwrapEnvelope,
  type AttachmentDownload,
  type AttachmentInfo,
  type ChallengeInfo,
  type CloseResult,
  type HealthStatus,
  type LocalLabTargetOptions,
  type LocalLabTimeouts,
  type Phase0Config,
  type ProbeResult,
  type StartResult,
  type SubmitResult,
} from './local-lab-protocol.ts';

export type {
  AttachmentDownload,
  AttachmentInfo,
  ChallengeInfo,
  CloseResult,
  HealthStatus,
  LocalLabTargetOptions,
  LocalLabTimeouts,
  Phase0Config,
  ProbeResult,
  StartResult,
  SubmitResult,
  SubmitVerdict,
} from './local-lab-protocol.ts';
export {
  DEFAULT_TIMEOUTS,
  TARGET_TOKEN_ENV_KEYS,
  TargetApiError,
  assertCleanLedger,
  entryUrlFromAddress,
  errorMessage,
  normalizeChallengeList,
  sleep,
} from './local-lab-protocol.ts';

export class LocalLabTarget {
  private readonly baseUrl: string;
  private readonly entryUrl: string;
  private readonly token: string;
  private readonly timeouts: Required<LocalLabTimeouts>;
  private readonly config: Phase0Config['target'];

  constructor(config: Phase0Config['target'], token?: string, options: LocalLabTargetOptions = {}) {
    this.config = config;
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.entryUrl = config.entryUrl;
    this.token = resolveToken(token);
    this.timeouts = { ...DEFAULT_TIMEOUTS, ...(options.timeouts ?? {}) };
  }

  private requireToken(): void {
    if (!this.token) {
      throw new TargetApiError(`missing target token: set ${TARGET_TOKEN_ENV_KEYS.join(' / ')}`);
    }
  }

  private buildError(action: string, status: number, json: unknown): TargetApiError {
    const data = unwrapEnvelope(json);
    const code = stringOrUndefined(data.code);
    const message = stringOrUndefined(data.message) ?? '';
    const detail = `${action} failed: HTTP ${status}${code ? ` [${code}]` : ''}${message ? ` ${message}` : ''}`.trim();
    return new TargetApiError(detail, status, code);
  }

  private async request(
    method: string,
    pathname: string,
    options: { body?: unknown; auth?: boolean; timeoutMs?: number } = {},
  ): Promise<{ status: number; json: unknown }> {
    const useAuth = options.auth !== false;
    if (useAuth) this.requireToken();
    const headers: Record<string, string> = { accept: 'application/json' };
    if (useAuth) {
      headers.Authorization = `Bearer ${this.token}`;
      headers.BENCHMARK_TOKEN = this.token;
    }
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch(`${this.baseUrl}${pathname}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(options.timeoutMs ?? this.timeouts.listMs),
    });
    const text = await response.text();
    let json: unknown = {};
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = { raw: text.slice(0, 300) };
      }
    }
    return { status: response.status, json };
  }

  async healthz(): Promise<HealthStatus> {
    const { status, json } = await this.request('GET', '/healthz', { auth: false, timeoutMs: this.timeouts.listMs });
    if (status < 200 || status >= 300) throw this.buildError('healthz', status, json);
    const data = unwrapEnvelope(json);
    const rawChallenges = Array.isArray(data.challenges) ? data.challenges : [];
    const challenges = rawChallenges
      .map((item) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return undefined;
        const obj = item as Record<string, unknown>;
        const uniqueCode = stringOrUndefined(obj.unique_code);
        return uniqueCode ? { uniqueCode, flagCount: numberOrUndefined(obj.flag_count) } : undefined;
      })
      .filter((item): item is { uniqueCode: string; flagCount: number | undefined } => item !== undefined);
    return {
      status: stringOrUndefined(data.status) ?? 'unknown',
      challengeCount: numberOrUndefined(data.challenge_count) ?? challenges.length,
      challenges,
    };
  }

  async listChallenges(): Promise<ChallengeInfo[]> {
    const { status, json } = await this.request('GET', '/openapi/v1/challenges', { timeoutMs: this.timeouts.listMs });
    if (status < 200 || status >= 300) throw this.buildError('listChallenges', status, json);
    return normalizeChallengeList(json);
  }

  async getChallenge(uniqueCode = this.config.uniqueCode): Promise<ChallengeInfo> {
    const challenge = (await this.listChallenges()).find((item) => item.uniqueCode === uniqueCode);
    if (!challenge) throw new TargetApiError(`challenge not found: ${uniqueCode}`, 404, 'challenge_not_found');
    return challenge;
  }

  async listAttachments(): Promise<AttachmentInfo[]> {
    const { status, json } = await this.request('GET', '/attachments/', { auth: false, timeoutMs: this.timeouts.listMs });
    if (status < 200 || status >= 300) throw this.buildError('listAttachments', status, json);
    const data = unwrapEnvelope(json);
    const raw = Array.isArray(json) ? json : data.attachments;
    return normalizeAttachments(raw);
  }

  async downloadAttachment(
    name: string,
    destPath: string,
    options: { expectedSha256?: string; timeoutMs?: number; auth?: boolean; downloadUrl?: string } = {},
  ): Promise<AttachmentDownload> {
    const nameOk = options.downloadUrl
      ? Boolean(name) && !name.includes('..') && !/[\\/]/.test(name) && name.trim().length > 0
      : /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name);
    if (!nameOk) {
      throw new TargetApiError(`invalid attachment name: ${name}`, 400, 'invalid_attachment_name');
    }
    const baseOrigin = new URL(this.baseUrl).origin;
    const url = options.downloadUrl ? new URL(options.downloadUrl, this.baseUrl + '/').toString() : `${this.baseUrl}/attachments/${encodeURIComponent(name)}`;
    if (new URL(url).origin !== baseOrigin) {
      throw new TargetApiError(`attachment cross origin forbidden: ${url}`, 400, 'attachment_cross_origin_forbidden');
    }
    const headers: Record<string, string> = {};
    if (options.auth) {
      this.requireToken();
      headers.Authorization = `Bearer ${this.token}`;
      headers.BENCHMARK_TOKEN = this.token;
    }
    const timeoutMs = options.timeoutMs ?? this.timeouts.downloadMs;
    const deadline = Date.now() + timeoutMs;
    let response: Awaited<ReturnType<typeof fetch>> | undefined;
    let currentUrl = url;
    for (let hop = 0; hop <= 3; hop += 1) {
      const remainMs = Math.max(1, deadline - Date.now());
      try {
        response = await fetch(currentUrl, { headers, redirect: 'manual', signal: AbortSignal.timeout(remainMs) });
      } catch (error) {
        throw new TargetApiError(`attachment download failed: ${errorMessage(error)}`, undefined, 'attachment_download_failed');
      }
      if (response.status >= 300 && response.status < 400) {
        const loc = response.headers.get('location');
        if (!loc) throw new TargetApiError(`attachment redirect missing location: ${response.status}`, response.status, 'attachment_redirect_invalid');
        const nextUrl = new URL(loc, currentUrl);
        // 安全红线：只允许同 origin 重定向，绝不把平台 token 跟随到外部地址。
        if (nextUrl.origin !== baseOrigin) {
          throw new TargetApiError(`attachment redirect cross origin forbidden to ${nextUrl.origin}`, response.status, 'attachment_redirect_forbidden');
        }
        currentUrl = nextUrl.toString();
        continue;
      }
      break;
    }
    if (!response) throw new TargetApiError('attachment too many redirects', 400, 'attachment_redirect_loop');
    if (response.status < 200 || response.status >= 300) {
      const text = await response.text().catch(() => '');
      let json: unknown = {};
      if (text) {
        try {
          json = JSON.parse(text);
        } catch {
          json = { raw: text.slice(0, 300) };
        }
      }
      throw this.buildError(`download attachment ${name}`, response.status, json);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    const sha256 = createHash('sha256').update(buffer).digest('hex');
    if (options.expectedSha256 && options.expectedSha256.toLowerCase() !== sha256) {
      throw new TargetApiError(
        `attachment sha256 mismatch: expected ${options.expectedSha256} got ${sha256}`,
        undefined,
        'attachment_sha256_mismatch',
      );
    }
    const absolutePath = path.resolve(destPath);
    await mkdir(path.dirname(absolutePath), { recursive: true });
    await writeFile(absolutePath, buffer);
    return {
      name,
      path: absolutePath,
      size: buffer.length,
      sha256,
      contentType: response.headers.get('content-type') ?? undefined,
    };
  }

  async close(uniqueCode = this.config.uniqueCode): Promise<CloseResult> {
    const pathname = `/openapi/v1/challenges/close?unique_code=${encodeURIComponent(uniqueCode)}`;
    const { status, json } = await this.request('POST', pathname, { timeoutMs: this.timeouts.closeMs });
    const data = unwrapEnvelope(json);
    if (status < 200 || status >= 300 || data.success === false) {
      throw this.buildError('close', status, json);
    }
    return {
      uniqueCode: stringOrUndefined(data.unique_code) ?? uniqueCode,
      status: stringOrUndefined(data.container_status) ?? 'unknown',
      containerAddr: stringArray(data.container_addr),
      message: stringOrUndefined(data.message),
      success: data.success !== false,
      httpStatus: status,
    };
  }

  async start(uniqueCode = this.config.uniqueCode): Promise<StartResult> {
    const pathname = `/openapi/v1/challenges/start?unique_code=${encodeURIComponent(uniqueCode)}`;
    const { status, json } = await this.request('POST', pathname, { timeoutMs: this.timeouts.startMs });
    const data = unwrapEnvelope(json);
    if (status < 200 || status >= 300 || data.success === false) {
      throw this.buildError('start', status, json);
    }
    const downloadUrls: Record<string, string> = {};
    if (data.download_urls && typeof data.download_urls === 'object' && !Array.isArray(data.download_urls)) {
      for (const [key, value] of Object.entries(data.download_urls as Record<string, unknown>)) {
        if (typeof value === 'string') downloadUrls[key] = value;
      }
    }
    return {
      uniqueCode: stringOrUndefined(data.unique_code) ?? uniqueCode,
      status: stringOrUndefined(data.container_status) ?? 'unknown',
      containerAddr: stringArray(data.container_addr),
      flagCount: numberOrUndefined(data.flag_count),
      attachments: normalizeAttachments(data.attachments),
      downloadUrls: Object.keys(downloadUrls).length > 0 ? downloadUrls : undefined,
      message: stringOrUndefined(data.message),
      success: data.success !== false,
      httpStatus: status,
    };
  }

  async probeEntry(entryUrl?: string, timeoutMs = this.timeouts.probeMs): Promise<ProbeResult> {
    const url = entryUrl ?? this.entryUrl;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: 'manual' });
      return { ok: true, status: response.status, url };
    } catch (error) {
      return { ok: false, error: errorMessage(error), url };
    }
  }

  async waitUntilReady(timeoutMs = 60_000, intervalMs = 2_000, entryUrl?: string): Promise<ProbeResult> {
    const deadline = Date.now() + timeoutMs;
    let last: ProbeResult = { ok: false, error: 'not probed', url: entryUrl ?? this.entryUrl };
    while (Date.now() < deadline) {
      last = await this.probeEntry(entryUrl);
      if (last.ok) return last;
      await sleep(intervalMs);
    }
    throw new TargetApiError(`target not ready within ${timeoutMs}ms: ${last.error ?? String(last.status)}`);
  }

  private readProgress(data: Record<string, unknown>): Pick<SubmitResult, 'correctCount' | 'totalCount' | 'matchedIndex' | 'awarded' | 'cumulativeScore'> {
    const correctCount = numberOrUndefined(data.correct_flag_count);
    const totalCount = numberOrUndefined(data.total_flag_count);
    const matchedIndex = data.matched_flag_index === null ? null : numberOrUndefined(data.matched_flag_index);
    const awarded = numberOrUndefined(data.awarded);
    const cumulativeScore = numberOrUndefined(data.cumulative_score);
    return { correctCount, totalCount, matchedIndex, awarded, cumulativeScore };
  }

  async submitFlag(flag: string, uniqueCode = this.config.uniqueCode): Promise<SubmitResult> {
    let response: { status: number; json: unknown };
    try {
      response = await this.request('POST', '/openapi/v1/challenges/submit', {
        body: { unique_code: uniqueCode, flag },
        timeoutMs: this.timeouts.submitMs,
      });
    } catch (error) {
      return { verdict: 'verification_unavailable', reason: 'verification_unavailable', platformMessage: errorMessage(error) };
    }
    const { status, json } = response;
    const data = unwrapEnvelope(json);
    const progress = this.readProgress(data);
    const platformMessage = stringOrUndefined(data.message)?.slice(0, 300);
    if (status === 409 || data.code === 'duplicate' || data.duplicate === true) {
      return { verdict: 'duplicate', reason: 'duplicate_accepted', ...progress, httpStatus: status, platformMessage };
    }
    if (status === 429) {
      return { verdict: 'rate_limited', reason: 'rate_limited', ...progress, httpStatus: status, platformMessage };
    }
    if (status === 408 || status >= 500) {
      return { verdict: 'verification_unavailable', reason: 'verification_unavailable', ...progress, httpStatus: status, platformMessage };
    }
    if (status === 401 || status === 403) {
      throw this.buildError('submit', status, json);
    }
    if (status >= 400) {
      // 400/404/405/413 等为请求或配置错误，不能误判为“答案错误”。
      throw this.buildError('submit', status, json);
    }
    if (data.correct === true) {
      return { verdict: 'accepted', ...progress, httpStatus: status, platformMessage };
    }
    if (data.correct === false) {
      return { verdict: 'rejected', reason: 'wrong_flag', ...progress, httpStatus: status, platformMessage };
    }
    throw new TargetApiError(`submit failed: unexpected response HTTP ${status}`, status, 'unexpected_response');
  }
}
