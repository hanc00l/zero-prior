import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';

export interface LlmProxyOptions {
  apiKey: string;
  /** 每轮运行的客户端令牌，调用方须通过 Authorization Bearer 或 x-api-key 提供。 */
  token: string;
  host?: string;
  port?: number;
  upstream?: string;
  allowedPaths?: string[];
  /** 仅 host 侧的 JSONL 诊断日志路径（不记录请求/响应体，也不记录密钥）。 */
  logPath?: string;
  /** 上游 socket 空闲超时（毫秒），默认 600 秒；设为 0 表示禁用。 */
  idleTimeoutMs?: number;
}

export interface LlmProxyInfo {
  url: string;
  host: string;
  port: number;
}

const HOP_BY_HOP = new Set(['content-length', 'transfer-encoding', 'connection', 'keep-alive', 'upgrade', 'te', 'trailer', 'proxy-authenticate', 'proxy-authorization']);

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function extractClientToken(request: IncomingMessage): string {
  const xApiKey = request.headers['x-api-key'];
  const rawKey = Array.isArray(xApiKey) ? xApiKey[0] : xApiKey;
  if (rawKey && rawKey.trim()) return rawKey.trim();
  const auth = request.headers.authorization;
  const rawAuth = Array.isArray(auth) ? auth[0] : auth;
  if (rawAuth) {
    const match = /^Bearer\s+(.+)$/i.exec(rawAuth.trim());
    if (match) return match[1].trim();
  }
  return '';
}

export class LlmProxy {
  private readonly options: LlmProxyOptions;
  private readonly host: string;
  private readonly port: number;
  private readonly upstream: URL;
  private readonly allowedPaths: Set<string>;
  private readonly idleTimeoutMs: number;
  private server: Server | undefined;
  private readonly agent: http.Agent;
  private info: LlmProxyInfo | undefined;
  private seq = 0;

  constructor(options: LlmProxyOptions) {
    this.options = options;
    this.host = options.host ?? '127.0.0.1';
    this.port = options.port ?? 8788;
    this.upstream = new URL(options.upstream ?? 'https://api.deepseek.com/anthropic');
    this.allowedPaths = new Set(options.allowedPaths ?? ['/v1/messages']);
    this.idleTimeoutMs = options.idleTimeoutMs ?? 600_000;
    // 使用显式设置超时的专用 Agent：否则 Node 26 默认的 5000ms Agent socket 超时
    // 会在复用 socket 时覆盖空闲超时设置。
    const AgentCtor = this.upstream.protocol === 'https:' ? https.Agent : http.Agent;
    this.agent = new AgentCtor({ keepAlive: true, timeout: this.idleTimeoutMs > 0 ? this.idleTimeoutMs : 0 });
    if (this.options.logPath) mkdirSync(path.dirname(this.options.logPath), { recursive: true });
  }

  async start(): Promise<LlmProxyInfo> {
    this.server = createServer((request, response) => { this.handle(request, response); });
    // 禁止 Node 默认的 300 秒 requestTimeout 掐断长时间的流式模型响应。
    this.server.requestTimeout = 0;
    this.server.headersTimeout = 60_000;
    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(this.port, this.host, () => resolve());
    });
    const address = this.server.address();
    const port = typeof address === 'object' && address !== null ? address.port : this.port;
    this.info = { url: `http://${this.host}:${port}`, host: this.host, port };
    return this.info;
  }

  async stop(): Promise<void> {
    if (!this.server) return;
    const server = this.server;
    this.server = undefined;
    this.agent.destroy();
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => { server.close(() => resolve()); setTimeout(() => resolve(), 1000).unref(); });
  }

  private log(entry: Record<string, unknown>): void {
    if (!this.options.logPath) return;
    try {
      appendFileSync(this.options.logPath, JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n');
    } catch { /* 诊断日志失败不得影响请求处理 */ }
  }

  private sendProxyError(response: ServerResponse, status: number, type: string, message: string): void {
    if (response.headersSent) {
      response.destroy();
      return;
    }
    response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify({ type: 'error', error: { type, message } }));
  }

  private handle(request: IncomingMessage, response: ServerResponse): void {
    const reqId = ++this.seq;
    const startedAt = Date.now();
    const pathOnly = (request.url ?? '').split('?')[0];
    if (request.method !== 'POST' || !this.allowedPaths.has(pathOnly)) {
      this.log({ reqId, event: 'policy_reject', reason: 'path_or_method', status: 404 });
      this.sendProxyError(response, 404, 'not_found_error', 'path not allowed on llm proxy');
      return;
    }
    const supplied = extractClientToken(request);
    if (!supplied || !safeEqual(supplied, this.options.token)) {
      this.log({ reqId, event: 'policy_reject', reason: 'auth', status: 401 });
      this.sendProxyError(response, 401, 'authentication_error', 'unauthorized llm proxy');
      return;
    }

    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const body = Buffer.concat(chunks);
      const headers: Record<string, string> = {};
      for (const [key, value] of Object.entries(request.headers)) {
        if (value === undefined) continue;
        if (['host', 'authorization', 'x-api-key', 'content-length', 'connection'].includes(key.toLowerCase())) continue;
        headers[key] = Array.isArray(value) ? value.join(', ') : value;
      }
      headers['authorization'] = `Bearer ${this.options.apiKey}`;
      headers['x-api-key'] = this.options.apiKey;
      headers['content-length'] = String(body.length);
      const upstreamPath = `${this.upstream.pathname.replace(/\/+$/, '')}${request.url ?? '/'}`;

      let ttfbMs: number | undefined;
      let bytes = 0;
      let settled = false;

      const upstreamReq = (this.upstream.protocol === 'https:' ? https : http).request({
        protocol: this.upstream.protocol,
        hostname: this.upstream.hostname,
        port: this.upstream.port || (this.upstream.protocol === 'https:' ? 443 : 80),
        path: upstreamPath,
        method: 'POST',
        headers,
        agent: this.agent,
      });

      upstreamReq.on('socket', (socket) => {
        if (this.idleTimeoutMs > 0) {
          socket.setTimeout(this.idleTimeoutMs);
          if (socket.connecting) socket.once('connect', () => { socket.setTimeout(this.idleTimeoutMs); });
        }
      });

      if (this.idleTimeoutMs > 0) {
        upstreamReq.setTimeout(this.idleTimeoutMs, () => {
          const err = new Error(`upstream socket idle timeout (${this.idleTimeoutMs}ms)`) as NodeJS.ErrnoException;
          err.code = 'UPSTREAM_IDLE_TIMEOUT';
          upstreamReq.destroy(err);
        });
      }

      const noteError = (stage: string, error: NodeJS.ErrnoException): void => {
        this.log({
          reqId, event: 'transport_error', stage, durationMs: Date.now() - startedAt, ttfbMs, bytes,
          errorName: error.name, errorMessage: error.message || '(empty)', errorCode: error.code ?? null, errorErrno: error.errno ?? null,
          upstream: upstreamPath,
        });
      };

      upstreamReq.on('response', (upstreamRes) => {
        ttfbMs = Date.now() - startedAt;
        const status = upstreamRes.statusCode ?? 502;
        const responseHeaders: Record<string, string | string[]> = {};
        for (const [key, value] of Object.entries(upstreamRes.headers)) {
          if (value === undefined) continue;
          if (HOP_BY_HOP.has(key.toLowerCase())) continue;
          responseHeaders[key] = value;
        }
        response.writeHead(status, responseHeaders);

        upstreamRes.on('data', (chunk: Buffer) => { bytes += chunk.length; });
        upstreamRes.on('error', (error: NodeJS.ErrnoException) => {
          if (!settled) {
            settled = true;
            noteError('response_stream', error);
            response.destroy(error);
          }
        });
        upstreamRes.on('aborted', () => {
          if (!settled) {
            settled = true;
            noteError('response_aborted', Object.assign(new Error('upstream response aborted before complete'), { code: 'ECONNRESET' }));
            if (!response.headersSent) {
              this.sendProxyError(response, 503, 'api_error', 'upstream response aborted before headers');
            } else {
              response.destroy();
            }
          }
        });
        upstreamRes.on('end', () => {
          if (!settled) {
            settled = true;
            this.log({ reqId, event: 'response', status, durationMs: Date.now() - startedAt, ttfbMs, bytes });
          }
        });
        upstreamRes.pipe(response);
      });

      upstreamReq.on('error', (error: NodeJS.ErrnoException) => {
        if (settled) return;
        settled = true;
        noteError(response.headersSent ? 'mid_stream' : 'pre_response', error);
        if (!response.headersSent) {
          const codeLabel = error.code ? ` code=${error.code}` : '';
          this.sendProxyError(response, 503, 'api_error', `llm proxy upstream transport failure (${error.message || 'empty message'}${codeLabel})`);
        } else {
          response.destroy(error);
        }
      });

      // 客户端在响应完成前中止：停止上游请求，释放连接与配额。
      response.on('close', () => {
        if (!response.writableEnded && !settled) {
          settled = true;
          const err = new Error('client closed connection before completion') as NodeJS.ErrnoException;
          err.code = 'CLIENT_ABORTED';
          noteError('client_abort', err);
          upstreamReq.destroy(err);
        }
      });

      upstreamReq.end(body);
    });
    request.on('error', () => {
      this.sendProxyError(response, 400, 'invalid_request_error', 'llm proxy request body error');
    });
  }
}
