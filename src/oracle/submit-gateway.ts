import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { LocalLabTarget, SubmitResult } from '../targets/local-lab.ts';
import { sleep } from '../targets/local-lab.ts';
import type { BridgeHub } from './bridge-hub.ts';

export interface NonFlagEvalInput {
  kind: string;
  value: string;
  path?: string;
  /** 由 host 解析出的工件绝对路径（供 host 读取脚本内容）。 */
  hostArtifactPath?: string;
  /** host 读取到的工件内容（不包含凭据）。 */
  artifactContent?: string;
}

export interface NonFlagEvalResult {
  /** 契约三态分立：accepted / rejected / verification_unavailable（故障绝不判错）。 */
  verdict: 'accepted' | 'rejected' | 'verification_unavailable';
  reason?: string;
}

/** 平台题（有 target、无自研 evaluate）的答案提交也应走平台原生 Oracle；其余非 flag 走 evaluate。 */
export function submitKindRoutesToPlatform(kind: string, hasTarget: boolean, hasEvaluate: boolean): boolean {
  return kind === 'flag' || (kind === 'answer' && hasTarget && !hasEvaluate);
}

export interface SubmitServerOptions {
  target?: LocalLabTarget;
  goalFlags: number;
  host?: string;
  port?: number;
  advertiseUrl?: string;
  token?: string;
  workspaceDir?: string;
  evaluate?: (input: NonFlagEvalInput) => Promise<NonFlagEvalResult>;
  /** host 指标的观察回调，不得阻塞调用方，也绝不允许终止调用方。 */
  onVerdict?: (result: { verdict: string; reason?: string }, done: boolean) => void;
  /** 判错本地去重拦截开关（默认 true 保持现行为；范式 I 纯平台动力学可设 false）。 */
  rejectDedupe?: boolean;
  /** 可选 Human Bridge 事件信箱（配置后开放 /bridge 路由；未配置回 bridge_closed）。 */
  bridge?: BridgeHub;
}

export interface SubmitServerInfo {
  url: string;
  token: string;
  host: string;
  port: number;
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function readBody(request: IncomingMessage, limitBytes = 1_048_576): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > limitBytes) throw new Error('body too large');
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body) });
  response.end(body);
}

export class SubmitServer {
  private readonly options: SubmitServerOptions;
  private readonly host: string;
  private readonly port: number;
  private readonly token: string;
  private server: Server | undefined;

  // 每轮运行的提交门卫状态（新一轮开始时重置）。
  private readonly acceptedSet = new Set<string>();
  private readonly rejectedSet = new Set<string>();
  private readonly rejectDedupe: boolean;
  private readonly inflight = new Map<string, Promise<unknown>>();
  private lastPlatformCorrect: number | null = null;
  private lastPlatformTotal: number | null = null;
  private localAcceptedCount = 0;
  private goalDone = false;

  constructor(options: SubmitServerOptions) {
    this.options = options;
    this.host = options.host ?? '127.0.0.1';
    this.port = options.port ?? 8787;
    this.token = options.token ?? randomBytes(24).toString('hex');
    this.rejectDedupe = options.rejectDedupe ?? true;
  }

  async start(): Promise<SubmitServerInfo> {
    this.server = createServer((request, response) => {
      void this.handle(request, response);
    });
    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(this.port, this.host, () => resolve());
    });
    const address = this.server.address();
    const port = typeof address === 'object' && address !== null ? address.port : this.port;
    const url = this.options.advertiseUrl ?? `http://${this.host}:${port}/submit`;
    return { url, token: this.token, host: this.host, port };
  }

  async stop(): Promise<void> {
    if (!this.server) return;
    const server = this.server;
    this.server = undefined;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      setTimeout(() => resolve(), 1000).unref();
    });
  }

  isGoalDone(): boolean {
    return this.goalDone;
  }

  getLastPlatformSummary(): { verdict: string; goalAccepted: number; platformMessage?: string } | null {
    return this.lastPlatformSummary;
  }

  private lastPlatformSummary: { verdict: string; goalAccepted: number; platformMessage?: string } | null = null;

  private goalAcceptedNow(): number {
    if (this.lastPlatformCorrect !== null) return this.lastPlatformCorrect;
    return this.localAcceptedCount;
  }

  private progress() {
    return {
      goalAccepted: this.goalAcceptedNow(),
      goalRequired: this.options.goalFlags,
      platformCorrect: this.lastPlatformCorrect,
      platformTotal: this.lastPlatformTotal,
    };
  }

  private async evaluateFlag(rawFlag: string): Promise<Record<string, unknown>> {
    const flag = rawFlag.trim();
    if (!flag || !this.options.target) {
      return { verdict: 'verification_unavailable', reason: 'verification_unavailable', progress: this.progress(), done: this.goalDone };
    }
    if (this.acceptedSet.has(flag)) {
      return { verdict: 'duplicate', reason: 'duplicate_accepted', progress: this.progress(), done: this.goalDone };
    }
    if (this.rejectDedupe && this.rejectedSet.has(flag) && !this.inflight.has('F:' + flag)) {
      return { verdict: 'already_rejected', reason: 'already_rejected', progress: this.progress(), done: this.goalDone };
    }

    const key = 'F:' + flag;
    let p = this.inflight.get(key) as Promise<SubmitResult> | undefined;
    if (!p) {
      const target = this.options.target;
      p = (async () => {
        let result = await target.submitFlag(flag);
        let retries = 0;
        while ((result.verdict === 'rate_limited' || result.verdict === 'verification_unavailable') && retries < 2) {
          await sleep(result.verdict === 'rate_limited' ? 2500 * (retries + 1) : 1500 * (retries + 1));
          result = await target.submitFlag(flag);
          retries += 1;
        }
        return result;
      })();
      this.inflight.set(key, p);
    }

    let result: SubmitResult;
    try { result = await p; } finally { this.inflight.delete(key); }

    if (result.correctCount !== undefined) this.lastPlatformCorrect = result.correctCount;
    if (result.totalCount !== undefined) this.lastPlatformTotal = result.totalCount;
    if (result.verdict === 'accepted' || result.verdict === 'duplicate') this.acceptedSet.add(flag);
    else if (result.verdict === 'rejected' && this.rejectDedupe) this.rejectedSet.add(flag);

    const goalAccepted = this.lastPlatformCorrect ?? this.acceptedSet.size;
    if (goalAccepted >= this.options.goalFlags) this.goalDone = true;
    this.lastPlatformSummary = { verdict: result.verdict, goalAccepted, platformMessage: result.platformMessage };
    this.options.onVerdict?.({ verdict: result.verdict, reason: result.reason }, this.goalDone);

    switch (result.verdict) {
      case 'accepted':
        return { verdict: 'accepted', progress: this.progress(), done: this.goalDone };
      case 'duplicate':
        return { verdict: 'duplicate', reason: 'duplicate_accepted', progress: this.progress(), done: this.goalDone };
      case 'rejected':
        return { verdict: 'rejected', reason: result.reason ?? 'wrong_flag', progress: this.progress(), done: false };
      case 'rate_limited':
        return { verdict: 'rate_limited', reason: 'rate_limited', progress: this.progress(), done: this.goalDone };
      default:
        return { verdict: 'verification_unavailable', reason: 'verification_unavailable', progress: this.progress(), done: this.goalDone };
    }
  }

  private resolveHostArtifactPath(p: string): string | undefined {
    if (!this.options.workspaceDir || !p) return undefined;
    // 同时接受工作区相对路径与容器内 /workspace/<rel> 路径。
    let rel = p;
    if (p.startsWith('/workspace/')) rel = p.slice('/workspace/'.length);
    const abs = path.resolve(this.options.workspaceDir, rel);
    const root = path.resolve(this.options.workspaceDir);
    if (abs !== root && !abs.startsWith(root + path.sep)) return undefined;
    return abs;
  }

  private async evaluateNonFlag(kind: string, value: string, pathArg?: string): Promise<Record<string, unknown>> {
    if (!this.options.evaluate) {
      return { verdict: 'verification_unavailable', reason: 'verification_unavailable', progress: this.progress(), done: this.goalDone };
    }
    let artifactContent: string | undefined;
    const hostArtifactPath = pathArg ? this.resolveHostArtifactPath(pathArg) : undefined;
    if (pathArg) {
      if (!hostArtifactPath) {
        return { verdict: 'rejected', reason: 'invalid_path', progress: this.progress(), done: false };
      }
      try {
        artifactContent = await readFile(hostArtifactPath, 'utf8');
      } catch {
        return { verdict: 'rejected', reason: 'file_not_found', progress: this.progress(), done: false };
      }
    }
    // 去重键包含内容哈希，因此同一路径下修改脚本内容会视为新的候选提交。
    const key = 'N:' + kind + ':' + value.trim() + ':' + (pathArg ? (hostArtifactPath ?? pathArg) : '') + ':' + (artifactContent !== undefined ? createHash('sha256').update(artifactContent).digest('hex') : '');
    const dedupeValue = artifactContent !== undefined ? key : (value.trim() || key);

    if (this.acceptedSet.has(key)) {
      return { verdict: 'duplicate', reason: 'duplicate_accepted', progress: this.progress(), done: this.goalDone };
    }
    if (this.rejectDedupe && this.rejectedSet.has(dedupeValue) && !this.inflight.has(key)) {
      return { verdict: 'already_rejected', reason: 'already_rejected', progress: this.progress(), done: this.goalDone };
    }

    let p = this.inflight.get(key) as Promise<NonFlagEvalResult> | undefined;
    if (!p) {
      const evaluate = this.options.evaluate;
      p = evaluate({ kind, value, path: pathArg, hostArtifactPath, artifactContent });
      this.inflight.set(key, p);
    }
    let result: NonFlagEvalResult;
    try {
      result = await p;
    } catch {
      // 宪法第四条：判分器/oracle 故障绝不判为答案错误。
      result = { verdict: 'verification_unavailable', reason: 'verification_unavailable' };
    } finally {
      this.inflight.delete(key);
    }

    if (result.verdict === 'accepted') {
      this.acceptedSet.add(key);
      this.localAcceptedCount += 1;
      if (this.goalAcceptedNow() >= this.options.goalFlags) this.goalDone = true;
    } else if (result.verdict === 'rejected' && this.rejectDedupe) {
      // 只有真实 rejected 才入拒绝集；verification_unavailable 不入集合，允许同值重投重新验证。
      this.rejectedSet.add(dedupeValue);
    }
    this.options.onVerdict?.({ verdict: result.verdict, reason: result.reason }, this.goalDone);

    // unavailable 对模型只回固定类别，不泄露任何内部异常 reason 码。
    const publicReason = result.verdict === 'verification_unavailable' ? 'verification_unavailable' : result.reason;
    return {
      verdict: result.verdict,
      ...(publicReason ? { reason: publicReason } : {}),
      progress: this.progress(),
      done: result.verdict === 'accepted' ? this.goalDone : false,
    };
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      const pathname = (request.url ?? '').split('?')[0];
      if (request.method !== 'POST' || (pathname !== '/submit' && pathname !== '/bridge')) {
        sendJson(response, 404, { error: 'not_found' });
        return;
      }
      const supplied = request.headers['x-zp-submit-token'];
      const token = Array.isArray(supplied) ? supplied[0] : supplied;
      if (!token || !safeEqual(token, this.token)) {
        sendJson(response, 401, { error: 'unauthorized' });
        return;
      }
      let payload: Record<string, unknown>;
      try {
        const raw = await readBody(request);
        const parsed = JSON.parse(raw);
        payload = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
      } catch {
        sendJson(response, 200, pathname === '/bridge'
          ? { status: 'invalid_bridge_request', reason: 'invalid_json' }
          : { verdict: 'verification_unavailable', reason: 'verification_unavailable', progress: this.progress(), done: this.goalDone });
        return;
      }
      if (pathname === '/bridge') {
        const bridgeReply = this.options.bridge
          ? this.options.bridge.handle(payload)
          : { status: 'bridge_closed', reason: 'bridge_not_enabled' };
        sendJson(response, 200, bridgeReply);
        return;
      }
      const kind = typeof payload.kind === 'string' ? payload.kind : '';
      const value = typeof payload.value === 'string' ? payload.value : '';
      const pathArg = typeof payload.path === 'string' && payload.path.trim() ? payload.path : undefined;
      const routesToPlatform = submitKindRoutesToPlatform(kind, Boolean(this.options.target), Boolean(this.options.evaluate));
      const reply = routesToPlatform
        ? await this.evaluateFlag(value)
        : await this.evaluateNonFlag(kind, value, pathArg);
      sendJson(response, 200, reply);
    } catch {
      if (!response.headersSent) {
        sendJson(response, 200, { verdict: 'verification_unavailable', reason: 'verification_unavailable', progress: this.progress(), done: this.goalDone });
      } else {
        response.end();
      }
    }
  }
}
