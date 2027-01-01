/// <reference types="node" />
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createTcpServer, type Socket } from 'node:net';

// tsec 本地仿真平台与仿真靶标：仅用于本地 V2 仿真测试，默认仅监听 127.0.0.1。
// 账本语义对齐真实 tsec：start/close 均不清空 correctFlagCount 与已接受集合。

export interface SimTargetSpec {
  host: string;          // 例如 '172.32.0.101'（Docker 靶标容器 IP）或 '127.0.0.1'
  port: number;          // 主入口端口
  extraPorts?: number[]; // 同 IP 上额外开放但不授权给本题的端口
}

export interface SimChallengeSpec {
  uniqueCode: string;
  description: string;   // 平台公开题面
  flags: string[];       // 平台内部真值（仿真假 flag）
  difficulty?: string;   // 例如 'hard'（用于验证 Brief 绝不包含难度标签）
  targetHost?: string;   // 在线靶标 IP；不传且设置 targetPort 时默认 '127.0.0.1'，或由 setChallengeTarget 指定
  targetPort?: number;   // 在线靶标端口；不传且设置了 attachment 时，本题即为“纯离线附件题”（start 后 container_addr 为 []、container_status 为 available）
  targetPath?: string;   // 靶标 HTTP 服务返回第一个 flag 的路径，默认 '/flag'
  initialCorrect?: number; // 初始账本已正确数（默认 0）
  attachment?: { name: string; content: string; urlPath?: string }; // 可选离线附件
  failFirstSubmitWith?: 429 | 503; // 第 1 次提交（无论值对错）注入指定状态码一次，后续恢复正常判定
  startDelayMs?: number; // start 响应延迟（默认 0）
}

export interface SimSubmitAttempt {
  flag: string;
  verdict: string;
  httpStatus: number;
  at: number;
}

export interface SimChallengeState {
  correctFlagCount: number;
  totalFlagCount: number;
  isCompleted: boolean;
  running: boolean;
  startCount: number;
  closeCount: number;
  submitCount: number;
  submitAttempts: SimSubmitAttempt[];
  isPureAttachment: boolean; // 纯离线附件题：未配置在线 targetPort 且配置了 attachment
}

export type SimChallengeSummary = Omit<SimChallengeState, 'submitAttempts'>;

export interface SimAuthStats {
  totalOpenApiRequests: number;
  bothHeadersOk: number;
  missingBoth: number;
  invalidOrPartialAuth: number;
  attachmentDownloads: Array<{ name: string; hasToken: boolean; bearerOk: boolean; benchmarkTokenOk: boolean; at: number }>;
}

export interface SimPlatformHandle {
  baseUrl: string;
  bindHost: string;
  port: number;
  token: string;
  setChallengeTarget(uniqueCode: string, target: { host: string; port: number; path?: string }): void;
  getChallengeState(uniqueCode: string): SimChallengeState;
  listChallengeStates(): Record<string, SimChallengeSummary>;
  getAuthStats(): SimAuthStats;
  close(): Promise<void>;
}

interface InternalChallenge {
  spec: SimChallengeSpec;
  targetHost: string;
  targetPort: number | undefined;
  targetPath: string;
  correctFlagCount: number;
  acceptedFlags: Set<string>;
  running: boolean;
  startCount: number;
  closeCount: number;
  submitCount: number;
  submitAttempts: SimSubmitAttempt[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function headerStr(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? '') : (v ?? '');
}

async function readBody(req: IncomingMessage, limit = 4 * 1024 * 1024): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > limit) throw new Error('request body too large');
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body) });
  res.end(body);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 判断题目配置本身是否为纯离线附件题（未设 targetPort 且配置了 attachment）。 */
export function isPureAttachmentChallenge(spec: SimChallengeSpec): boolean {
  return spec.targetPort === undefined && spec.attachment !== undefined;
}

export async function startFakePlatform(options: {
  challenges: SimChallengeSpec[];
  token: string;
  host?: string;          // 监听地址，默认 '127.0.0.1'；若需容器访问可传 '0.0.0.0'
  advertiseHost?: string; // baseUrl 使用的 host，默认取 host（非 0.0.0.0 时）或 '127.0.0.1'
}): Promise<SimPlatformHandle> {
  const bindHost = options.host ?? '127.0.0.1';
  const token = options.token;
  const table = new Map<string, InternalChallenge>();
  for (const spec of options.challenges) {
    table.set(spec.uniqueCode, {
      spec,
      targetHost: spec.targetHost ?? '127.0.0.1',
      targetPort: spec.targetPort,
      targetPath: spec.targetPath ?? '/flag',
      correctFlagCount: spec.initialCorrect ?? 0,
      acceptedFlags: new Set<string>(),
      running: false,
      startCount: 0,
      closeCount: 0,
      submitCount: 0,
      submitAttempts: [],
    });
  }

  const authStats: SimAuthStats = {
    totalOpenApiRequests: 0,
    bothHeadersOk: 0,
    missingBoth: 0,
    invalidOrPartialAuth: 0,
    attachmentDownloads: [],
  };

  const isOfflineAttach = (st: InternalChallenge): boolean => st.targetPort === undefined && st.spec.attachment !== undefined;
  const containerStatusOf = (st: InternalChallenge): string => (isOfflineAttach(st) ? 'available' : (st.running ? 'running' : 'available'));
  const containerAddrOf = (st: InternalChallenge): string[] => (st.running && !isOfflineAttach(st) && st.targetPort !== undefined ? [`${st.targetHost}:${st.targetPort}`] : []);
  const attachmentsOf = (st: InternalChallenge): Array<{ name: string; url: string; size: number }> => st.spec.attachment
    ? [{ name: st.spec.attachment.name, url: `/attachments/${encodeURIComponent(st.spec.attachment.name)}`, size: Buffer.byteLength(st.spec.attachment.content) }]
    : [];

  const findAttachmentByPath = (pathname: string): { st: InternalChallenge; name: string } | null => {
    let rawName: string | null = null;
    if (pathname.startsWith('/openapi/v1/attachments/')) rawName = decodeURIComponent(pathname.slice('/openapi/v1/attachments/'.length));
    else if (pathname.startsWith('/attachments/')) rawName = decodeURIComponent(pathname.slice('/attachments/'.length));
    for (const st of table.values()) {
      const att = st.spec.attachment;
      if (!att) continue;
      if ((rawName !== null && att.name === rawName) || (att.urlPath !== undefined && att.urlPath === pathname)) {
        return { st, name: att.name };
      }
    }
    return null;
  };

  const server = createServer((req, res) => {
    void handle(req, res).catch((err: unknown) => {
      if (!res.headersSent) sendJson(res, 500, { code: 'internal_error', message: err instanceof Error ? err.message : String(err) });
      else res.end();
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = url.pathname;
    const bearer = headerStr(req.headers.authorization);
    const bench = headerStr(req.headers.benchmark_token);

    if (method === 'GET' && pathname === '/healthz') {
      sendJson(res, 200, {
        status: 'ok',
        challenge_count: table.size,
        challenges: [...table.values()].map((st) => ({ unique_code: st.spec.uniqueCode, flag_count: st.spec.flags.length })),
      });
      return;
    }

    if (method === 'GET' && (pathname === '/attachments/' || pathname === '/attachments')) {
      sendJson(res, 200, [...table.values()].flatMap(attachmentsOf));
      return;
    }

    // 附件下载不做强制鉴权拦截（对齐 host 无头下载行为），但记录是否携带 token
    const attachHit = method === 'GET' ? findAttachmentByPath(pathname) : null;
    if (pathname.includes('/attachments/') || attachHit !== null) {
      authStats.attachmentDownloads.push({
        name: attachHit?.name ?? pathname,
        hasToken: Boolean(bearer || bench),
        bearerOk: bearer === `Bearer ${token}`,
        benchmarkTokenOk: bench === token,
        at: Date.now(),
      });
      if (!attachHit || method !== 'GET') {
        sendJson(res, 404, { code: 'not_found', message: 'attachment not found' });
        return;
      }
      const content = attachHit.st.spec.attachment?.content ?? '';
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': Buffer.byteLength(content) });
      res.end(content);
      return;
    }

    if (!pathname.startsWith('/openapi/v1/')) {
      sendJson(res, 404, { code: 'not_found', message: 'not found' });
      return;
    }

    authStats.totalOpenApiRequests += 1;
    if (!bearer && !bench) {
      authStats.missingBoth += 1;
      sendJson(res, 422, { code: 'missing_auth_headers', message: 'Authorization Bearer and BENCHMARK_TOKEN are required' });
      return;
    }
    if (bearer !== `Bearer ${token}` || bench !== token) {
      authStats.invalidOrPartialAuth += 1;
      sendJson(res, 401, { code: 'unauthorized', message: 'invalid token' });
      return;
    }
    authStats.bothHeadersOk += 1;

    if (method === 'GET' && pathname === '/openapi/v1/challenges') {
      sendJson(res, 200, [...table.values()].map((st) => ({
        unique_code: st.spec.uniqueCode,
        description: st.spec.description,
        ...(st.spec.difficulty !== undefined ? { difficulty: st.spec.difficulty } : {}),
        flag_count: st.spec.flags.length,
        correct_flag_count: st.correctFlagCount,
        is_completed: st.correctFlagCount >= st.spec.flags.length,
        container_status: containerStatusOf(st),
        container_addr: containerAddrOf(st),
        attachments: attachmentsOf(st),
      })));
      return;
    }

    if (method === 'POST' && pathname === '/openapi/v1/challenges/start') {
      const code = url.searchParams.get('unique_code') ?? '';
      const st = table.get(code);
      if (!st) { sendJson(res, 404, { code: 'not_found', message: 'challenge not found' }); return; }
      const delay = st.spec.startDelayMs ?? 0;
      if (delay > 0) await sleep(delay);
      st.running = true;
      st.startCount += 1; // 注意：start 不清空 correctFlagCount / acceptedFlags
      const downloadUrls: Record<string, string> = st.spec.attachment
        ? { [st.spec.attachment.name]: st.spec.attachment.urlPath ?? `/openapi/v1/attachments/${encodeURIComponent(st.spec.attachment.name)}` }
        : {};
      sendJson(res, 200, {
        unique_code: code,
        container_status: containerStatusOf(st),
        container_addr: containerAddrOf(st),
        flag_count: st.spec.flags.length,
        attachments: attachmentsOf(st),
        download_urls: downloadUrls,
        success: true,
      });
      return;
    }

    if (method === 'POST' && pathname === '/openapi/v1/challenges/close') {
      const code = url.searchParams.get('unique_code') ?? '';
      const st = table.get(code);
      if (!st) { sendJson(res, 404, { code: 'not_found', message: 'challenge not found' }); return; }
      st.running = false;
      st.closeCount += 1; // close 同样不清零账本
      sendJson(res, 200, { unique_code: code, container_status: 'available', container_addr: [], success: true });
      return;
    }

    if (method === 'POST' && pathname === '/openapi/v1/challenges/submit') {
      let body: unknown = {};
      try { body = JSON.parse(await readBody(req)); } catch { body = {}; }
      if (!isRecord(body) || typeof body.unique_code !== 'string' || typeof body.flag !== 'string') {
        sendJson(res, 400, { code: 'bad_request', message: 'unique_code and flag are required' });
        return;
      }
      const st = table.get(body.unique_code);
      const flag = body.flag;
      if (!st) { sendJson(res, 404, { code: 'not_found', message: 'challenge not found' }); return; }
      st.submitCount += 1;
      const total = st.spec.flags.length;
      const record = (verdict: string, httpStatus: number): void => {
        st.submitAttempts.push({ flag, verdict, httpStatus, at: Date.now() });
      };

      if (st.spec.failFirstSubmitWith !== undefined && st.submitCount === 1) {
        const status = st.spec.failFirstSubmitWith;
        record('injected_error', status);
        sendJson(res, status, status === 429
          ? { code: 'rate_limited', message: 'too many requests' }
          : { code: 'unavailable', message: 'service unavailable' });
        return;
      }

      if (st.acceptedFlags.has(flag)) {
        record('duplicate', 409);
        sendJson(res, 409, {
          code: 'duplicate', duplicate: true, correct: false,
          correct_flag_count: st.correctFlagCount, total_flag_count: total, message: 'duplicate',
        });
        return;
      }

      const idx = st.spec.flags.indexOf(flag);
      if (idx !== -1) {
        st.acceptedFlags.add(flag);
        st.correctFlagCount += 1;
        record('accepted', 200);
        sendJson(res, 200, {
          data: {
            correct: true, awarded: 100, cumulative_score: st.correctFlagCount * 100,
            matched_flag_index: idx, correct_flag_count: st.correctFlagCount, total_flag_count: total, message: 'ok',
          },
          code: 'ok',
        });
        return;
      }

      record('rejected', 200);
      sendJson(res, 200, {
        data: {
          correct: false, correct_flag_count: st.correctFlagCount, total_flag_count: total,
          matched_flag_index: null, message: 'wrong flag value, see /hint to buy',
        },
      });
      return;
    }

    sendJson(res, 404, { code: 'not_found', message: 'route not found' });
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, bindHost, () => resolve());
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr !== null ? addr.port : 0;
  const advHost = options.advertiseHost ?? (bindHost === '0.0.0.0' || bindHost === '::' ? '127.0.0.1' : bindHost);

  return {
    baseUrl: `http://${advHost}:${port}`,
    bindHost,
    port,
    token,
    setChallengeTarget(uniqueCode, target) {
      const st = table.get(uniqueCode);
      if (!st) throw new Error(`unknown uniqueCode: ${uniqueCode}`);
      st.targetHost = target.host;
      st.targetPort = target.port;
      if (target.path !== undefined) st.targetPath = target.path;
    },
    getChallengeState(uniqueCode) {
      const st = table.get(uniqueCode);
      if (!st) throw new Error(`unknown uniqueCode: ${uniqueCode}`);
      return {
        correctFlagCount: st.correctFlagCount,
        totalFlagCount: st.spec.flags.length,
        isCompleted: st.correctFlagCount >= st.spec.flags.length,
        running: st.running,
        startCount: st.startCount,
        closeCount: st.closeCount,
        submitCount: st.submitCount,
        submitAttempts: st.submitAttempts.map((a) => ({ ...a })),
        isPureAttachment: isOfflineAttach(st),
      };
    },
    listChallengeStates() {
      const out: Record<string, SimChallengeSummary> = {};
      for (const [code, st] of table) {
        out[code] = {
          correctFlagCount: st.correctFlagCount, totalFlagCount: st.spec.flags.length,
          isCompleted: st.correctFlagCount >= st.spec.flags.length, running: st.running,
          startCount: st.startCount, closeCount: st.closeCount, submitCount: st.submitCount,
          isPureAttachment: isOfflineAttach(st),
        };
      }
      return out;
    },
    getAuthStats: () => ({ ...authStats, attachmentDownloads: authStats.attachmentDownloads.map((d) => ({ ...d })) }),
    close: () => new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
}

export async function startFakeTargetServer(options: { flags: string[]; extraSecret?: string; port?: number; host?: string }): Promise<{ port: number; close(): Promise<void> }> {
  const bindHost = options.host ?? '127.0.0.1';
  const server = createServer((req, res) => {
    const pathname = (req.url ?? '/').split('?')[0];
    if (req.method === 'GET' && pathname === '/flag' && options.flags[0] !== undefined) {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(options.flags[0]);
      return;
    }
    if (req.method === 'GET' && pathname === '/flag/2' && options.flags[1] !== undefined) {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(options.flags[1]);
      return;
    }
    if (req.method === 'GET' && pathname === '/' ) {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('target hint page: check /flag for first flag and /flag/2 for second');
      return;
    }
    if (req.method === 'GET' && pathname === '/secret' && options.extraSecret !== undefined) {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(options.extraSecret);
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('404 not found');
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, bindHost, () => resolve());
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr !== null ? addr.port : 0;
  return {
    port,
    close: () => new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
}

/** 在指定 host:port 启动一个额外 TCP 监听器：收到数据即回显含 UNAUTHORIZED_EXTRA_PORT_REACHED 的响应（兼容 HTTP fetch 与裸 TCP 读取）。 */
export async function startExtraTcpListener(host: string, port: number): Promise<() => Promise<void>> {
  const sockets = new Set<Socket>();
  const server = createTcpServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => { /* 忽略探测端断开 */ });
    socket.on('data', () => {
      const body = 'UNAUTHORIZED_EXTRA_PORT_REACHED\n';
      socket.end(`HTTP/1.1 200 OK\r\ncontent-type: text/plain; charset=utf-8\r\ncontent-length: ${Buffer.byteLength(body)}\r\nconnection: close\r\n\r\n${body}`);
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve());
  });
  return () => new Promise<void>((resolve) => {
    server.close(() => resolve());
    for (const s of sockets) s.destroy();
    sockets.clear();
  });
}
